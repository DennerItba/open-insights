import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createWriteStream, writeFileSync } from "node:fs";
import { access, mkdir, readFile, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { getDataDir } from "./store.mjs";

const OWNER = "DennerItba";
const REPOSITORY = "open-insights";
const RELEASES_API = `https://api.github.com/repos/${OWNER}/${REPOSITORY}/releases/latest`;
const RELEASES_PAGE = `https://github.com/${OWNER}/${REPOSITORY}/releases/latest`;
const DOWNLOAD_PREFIX = `https://github.com/${OWNER}/${REPOSITORY}/releases/download/`;

function normalizeVersion(value) {
  const match = String(value || "").trim().replace(/^v/i, "").match(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  if (!match) return null;
  return { text: match[0], parts: match.slice(1).map(Number) };
}

function compareVersions(left, right) {
  const a = normalizeVersion(left);
  const b = normalizeVersion(right);
  if (!a || !b) return 0;
  for (let index = 0; index < 3; index += 1) {
    if (a.parts[index] > b.parts[index]) return 1;
    if (a.parts[index] < b.parts[index]) return -1;
  }
  return 0;
}

function validDownloadAssetUrl(url) {
  return typeof url === "string" && url.startsWith(DOWNLOAD_PREFIX) ? url : null;
}

function extractDigestSha256(digestValue) {
  const match = /^sha256:([a-f0-9]{64})$/i.exec(String(digestValue || "").trim());
  return match ? match[1].toLowerCase() : null;
}

export function parseSha256Checksum(text, targetFileName) {
  const content = String(text || "");
  const needle = String(targetFileName || "").trim().toLowerCase();
  if (!needle) return null;

  // Formato padrão: "<64hex>  NomeArquivo.zip" ou "<64hex> *NomeArquivo.zip"
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    const m = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(line);
    if (m) {
      const filePart = m[2].trim().replace(/^.*[\\/]/, "").toLowerCase();
      if (filePart === needle) return m[1].toLowerCase();
    }
  }

  // Formato PowerShell Get-FileHash | Format-List
  let pendingHash = null;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    const hm = /^Hash\s*:\s*([a-f0-9]{64})$/i.exec(line);
    if (hm) {
      pendingHash = hm[1].toLowerCase();
      continue;
    }
    const pm = /^Path\s*:\s*(.+)$/i.exec(line);
    if (pm && pendingHash) {
      const filePart = pm[1].trim().replace(/^.*[\\/]/, "").toLowerCase();
      if (filePart === needle) return pendingHash;
      pendingHash = null;
    }
  }
  return null;
}

async function computeFileSha256(filePath) {
  const bytes = await readFile(filePath);
  return createHash("sha256").update(bytes).digest("hex");
}

async function pathExists(p) {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

export function createAppUpdateChecker({
  fetchImpl = globalThis.fetch,
  cacheTtlMs = 15 * 60 * 1000,
  now = () => Date.now(),
} = {}) {
  let cachedRelease = null;
  let cacheExpiresAt = 0;
  let pendingRequest = null;

  async function fetchLatestRelease() {
    if (pendingRequest) return pendingRequest;
    pendingRequest = (async () => {
      const response = await fetchImpl(RELEASES_API, {
        headers: {
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "WDTECH-Fiscal-Manager",
        },
        signal: AbortSignal.timeout(8000),
      });
      if (response.status === 404) {
        const err = new Error("Nenhuma versão estável publicada ainda no GitHub.");
        err.code = "NO_STABLE_RELEASE";
        throw err;
      }
      if (!response.ok) throw new Error(`GitHub Releases respondeu HTTP ${response.status}.`);
      const release = await response.json();
      if (release?.draft || release?.prerelease) throw new Error("A versão publicada não é uma release estável.");

      const version = normalizeVersion(release?.tag_name);
      if (!version) throw new Error("A release mais recente não possui uma versão semântica válida.");

      const assets = Array.isArray(release.assets) ? release.assets : [];
      const expectedExeName = `WDTECH-Fiscal-Manager-Setup-${version.text}.exe`;
      const expectedZipName = `WDTECH-Fiscal-Manager-Update-${version.text}.zip`;

      const exeAsset = assets.find((item) => item?.name === expectedExeName) || null;
      const zipAsset = assets.find((item) => item?.name === expectedZipName) || null;
      const checksumAsset = assets.find((item) => String(item?.name || "").toUpperCase() === "SHA256.TXT") || null;

      const validDownloadUrl = validDownloadAssetUrl(exeAsset?.browser_download_url);
      const validPackageUrl = validDownloadAssetUrl(zipAsset?.browser_download_url);
      const validChecksumUrl = validDownloadAssetUrl(checksumAsset?.browser_download_url);

      const releaseUrl =
        typeof release.html_url === "string" &&
        release.html_url.startsWith(`https://github.com/${OWNER}/${REPOSITORY}/releases/tag/`)
          ? release.html_url
          : RELEASES_PAGE;

      return {
        latestVersion: version.text,
        downloadUrl: validDownloadUrl,
        assetSize: Number.isFinite(Number(exeAsset?.size)) ? Number(exeAsset.size) : null,
        packageName: validPackageUrl ? expectedZipName : null,
        packageUrl: validPackageUrl,
        packageSize: Number.isFinite(Number(zipAsset?.size)) ? Number(zipAsset.size) : null,
        packageSha256: extractDigestSha256(zipAsset?.digest),
        checksumUrl: validChecksumUrl,
        releaseUrl,
        releaseNotes: String(release.body || "").slice(0, 4000),
        publishedAt: release.published_at || null,
      };
    })();

    try {
      const release = await pendingRequest;
      cachedRelease = release;
      cacheExpiresAt = now() + cacheTtlMs;
      return release;
    } finally {
      pendingRequest = null;
    }
  }

  return async function checkForAppUpdate(currentVersion, { force = false } = {}) {
    const current = normalizeVersion(currentVersion);
    const checkedAt = new Date(now()).toISOString();
    const repository = `${OWNER}/${REPOSITORY}`;

    if (!current) {
      return {
        currentVersion: String(currentVersion || "desconhecida"),
        latestVersion: null,
        updateAvailable: false,
        canAutoApply: false,
        downloadUrl: null,
        packageUrl: null,
        packageSize: null,
        releaseUrl: RELEASES_PAGE,
        releaseNotes: "",
        publishedAt: null,
        checkedAt,
        repository,
        errorReason: "Versão local inválida.",
        checkFailed: true,
      };
    }

    let release;
    try {
      release = !force && cachedRelease && now() < cacheExpiresAt ? cachedRelease : await fetchLatestRelease();
    } catch (error) {
      const isNoRelease = error && typeof error === "object" && "code" in error && error.code === "NO_STABLE_RELEASE";
      return {
        currentVersion: current.text,
        latestVersion: null,
        updateAvailable: false,
        canAutoApply: false,
        downloadUrl: null,
        packageUrl: null,
        packageSize: null,
        releaseUrl: RELEASES_PAGE,
        releaseNotes: "",
        publishedAt: null,
        checkedAt,
        repository,
        errorReason: error instanceof Error ? error.message : "Não foi possível consultar o GitHub.",
        noStableRelease: Boolean(isNoRelease),
        checkFailed: !isNoRelease,
      };
    }

    const isNewer = compareVersions(release.latestVersion, current.text) > 0;
    const hasArtifact = Boolean(release.downloadUrl || release.packageUrl);
    const updateAvailable = Boolean(isNewer && hasArtifact);
    const canAutoApply = Boolean(isNewer && release.packageUrl);

    return {
      currentVersion: current.text,
      ...release,
      updateAvailable,
      canAutoApply,
      message: updateAvailable ? "Existe uma atualização disponível" : null,
      checkedAt,
      repository,
      errorReason: null,
      checkFailed: false,
    };
  };
}

let activeInAppUpdate = null;

async function defaultExtractZip(zipPath, destDir) {
  await mkdir(destDir, { recursive: true });
  await new Promise((resolve, reject) => {
    const child = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`,
      ],
      { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
    );
    let stderr = "";
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `Expand-Archive retornou código ${code}.`));
    });
  });
}

function defaultSpawnApplier({ appRoot, stagingDir, rollbackDir, targetVersion, serverPid, port, resultFile }) {
  const scriptPath = join(appRoot, "scripts", "apply-app-update.ps1");
  const updatesDir = join(resultFile, "..");
  const vbsPath = join(updatesDir, "launch-apply-update.vbs");
  const logFile = join(updatesDir, "apply-update.log");
  const psArgs = [
    "powershell.exe",
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
    "-WindowStyle",
    "Hidden",
    "-File",
    `"${scriptPath}"`,
    "-AppRoot",
    `"${appRoot}"`,
    "-StagingDir",
    `"${stagingDir}"`,
    "-RollbackDir",
    `"${rollbackDir}"`,
    "-TargetVersion",
    `"${targetVersion}"`,
    "-ServerPid",
    String(serverPid),
    "-Port",
    String(port),
    "-ResultFile",
    `"${resultFile}"`,
    "-LogFile",
    `"${logFile}"`,
  ].join(" ");

  // No Windows, usa WMI Win32_Process.Create para escapar de qualquer Job Object pai
  // (ex.: terminal, IDE ou daemon), com fallback para WScript.Shell.Run(..., 0, False).
  const escapedCmd = psArgs.replace(/"/g, '""');
  const vbsBody = [
    "On Error Resume Next",
    `cmd = "${escapedCmd}"`,
    'Set wmi = GetObject("winmgmts:\\\\.\\root\\cimv2:Win32_Process")',
    'Set startup = GetObject("winmgmts:\\\\.\\root\\cimv2:Win32_ProcessStartup").SpawnInstance_',
    "startup.ShowWindow = 0",
    "rc = -1",
    "If Err.Number = 0 Then",
    "  rc = wmi.Create(cmd, Null, startup, pid)",
    "End If",
    "If Err.Number <> 0 Or rc <> 0 Then",
    "  Err.Clear",
    '  CreateObject("WScript.Shell").Run cmd, 0, False',
    "End If",
    "",
  ].join("\r\n");
  writeFileSync(vbsPath, vbsBody, "utf8");
  const child = spawn("wscript.exe", [vbsPath], { windowsHide: true, stdio: "ignore" });
  child.unref();
}

export async function getInAppUpdateStatus(dataDir = getDataDir()) {
  let lastResult = null;
  try {
    const raw = await readFile(join(dataDir, "updates", "last-update-result.json"), "utf8");
    lastResult = JSON.parse(raw);
  } catch {
    // Sem histórico ainda
  }
  return {
    job: activeInAppUpdate ? { ...activeInAppUpdate } : null,
    lastResult,
  };
}

/**
 * Executa a atualização leve (.zip) diretamente dentro do sistema:
 * 1. Confere versão mais recente no GitHub Releases
 * 2. Baixa o pacote leve (.zip ~0,7 MB) com progresso em tempo real
 * 3. Valida obrigatoriamente o hash SHA-256 (digest do GitHub ou SHA256.txt)
 * 4. Extrai para staging e valida integridade (package.json, server/index.mjs, dist/index.html)
 * 5. Aciona apply-app-update.ps1 desacoplado com backup de rollback automático e reinício do servidor
 */
export function startInAppUpdate({
  checker,
  currentVersion,
  appRoot,
  dataDir = getDataDir(),
  port = 3170,
  fetchImpl = globalThis.fetch,
  extractZip = defaultExtractZip,
  spawnApplier = defaultSpawnApplier,
  allowGitRepo = false,
  onCompleted = null,
}) {
  if (activeInAppUpdate && activeInAppUpdate.status === "running") {
    return { ...activeInAppUpdate };
  }

  const job = {
    id: randomUUID(),
    status: "running",
    stage: "checking",
    stageLabel: "Verificando pacote oficial no GitHub...",
    progress: 5,
    currentVersion: String(currentVersion || ""),
    targetVersion: null,
    downloadedBytes: 0,
    totalBytes: 0,
    sha256: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
  };
  activeInAppUpdate = job;

  void (async () => {
    const updatesDir = join(dataDir, "updates");
    let zipPath = "";
    let stagingDir = "";

    try {
      if (!allowGitRepo && (await pathExists(join(appRoot, ".git")))) {
        throw new Error(
          "Atualização automática in-app bloqueada em pasta de desenvolvimento (.git). Execute no aplicativo instalado.",
        );
      }
      if (!(await pathExists(join(appRoot, "scripts", "apply-app-update.ps1")))) {
        throw new Error("Script auxiliar scripts/apply-app-update.ps1 não encontrado na instalação.");
      }

      const info = await checker(currentVersion, { force: true });
      if (!info.updateAvailable || !info.canAutoApply || !info.packageUrl || !info.latestVersion) {
        throw new Error(
          info.updateAvailable
            ? "Esta release ainda não possui pacote leve (.zip) para atualização automática. Use o instalador .exe."
            : "O aplicativo já está na versão mais recente publicada.",
        );
      }

      job.targetVersion = info.latestVersion;
      job.totalBytes = Number(info.packageSize || 0);
      job.stage = "downloading";
      job.stageLabel = `Baixando atualização leve v${info.latestVersion}...`;
      job.progress = 12;

      await mkdir(updatesDir, { recursive: true, mode: 0o700 });
      zipPath = join(updatesDir, `WDTECH-Fiscal-Manager-Update-${info.latestVersion}.zip`);
      stagingDir = join(updatesDir, `staging-${info.latestVersion}-${job.id.slice(0, 8)}`);
      const rollbackDir = join(updatesDir, `rollback-from-${info.currentVersion}`);
      const resultFile = join(updatesDir, "last-update-result.json");

      // 1. Download do pacote .zip com acompanhamento de bytes
      const res = await fetchImpl(info.packageUrl, {
        headers: { "User-Agent": "WDTECH-Fiscal-Manager" },
        signal: AbortSignal.timeout(90_000),
      });
      if (!res.ok) {
        throw new Error(`Falha ao baixar pacote de atualização (HTTP ${res.status}).`);
      }
      const contentLen = Number(res.headers?.get?.("content-length") || 0);
      if (contentLen > 0) job.totalBytes = contentLen;

      if (res.body && typeof res.body.getReader === "function") {
        const reader = res.body.getReader();
        const out = createWriteStream(zipPath, { mode: 0o600 });
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              out.write(Buffer.from(value));
              job.downloadedBytes += value.byteLength;
              if (job.totalBytes > 0) {
                const ratio = Math.min(1, job.downloadedBytes / job.totalBytes);
                job.progress = Math.round(12 + ratio * 43);
              }
            }
          }
        } finally {
          await new Promise((resolve, reject) => {
            out.on("error", reject);
            out.end(resolve);
          });
        }
      } else {
        const buf = Buffer.from(await res.arrayBuffer());
        job.downloadedBytes = buf.byteLength;
        job.totalBytes = buf.byteLength;
        await mkdir(updatesDir, { recursive: true, mode: 0o700 });
        const out = createWriteStream(zipPath, { mode: 0o600 });
        await new Promise((resolve, reject) => {
          out.on("error", reject);
          out.end(buf, resolve);
        });
      }

      const fileInfo = await stat(zipPath);
      if (fileInfo.size < 1024) {
        throw new Error("Pacote baixado está corrompido ou vazio.");
      }

      // 2. Validação criptográfica SHA-256 obrigatória
      job.stage = "verifying";
      job.stageLabel = "Validando integridade SHA-256 do pacote...";
      job.progress = 62;

      let expectedSha = info.packageSha256 || null;
      if (!expectedSha && info.checksumUrl && info.packageName) {
        const shaRes = await fetchImpl(info.checksumUrl, {
          headers: { "User-Agent": "WDTECH-Fiscal-Manager" },
          signal: AbortSignal.timeout(15_000),
        });
        if (shaRes.ok) {
          const shaText = await shaRes.text();
          expectedSha = parseSha256Checksum(shaText, info.packageName);
        }
      }
      if (!expectedSha) {
        throw new Error("Assinatura SHA-256 do pacote não disponível na release do GitHub; atualização abortada por segurança.");
      }

      const actualSha = await computeFileSha256(zipPath);
      job.sha256 = actualSha;
      if (actualSha !== expectedSha) {
        await rm(zipPath, { force: true }).catch(() => {});
        throw new Error("Falha de integridade SHA-256: o pacote baixado não confere com a release oficial.");
      }

      // 3. Extração e verificação estrutural em área de staging
      job.stage = "extracting";
      job.stageLabel = "Extraindo e validando arquivos da nova versão...";
      job.progress = 76;

      await rm(stagingDir, { recursive: true, force: true }).catch(() => {});
      await extractZip(zipPath, stagingDir);

      const stagedPkgPath = join(stagingDir, "package.json");
      const stagedServerPath = join(stagingDir, "server", "index.mjs");
      const stagedDistPath = join(stagingDir, "dist", "index.html");
      if (
        !(await pathExists(stagedPkgPath)) ||
        !(await pathExists(stagedServerPath)) ||
        !(await pathExists(stagedDistPath))
      ) {
        throw new Error("Pacote de atualização incompleto (arquivos essenciais ausentes no .zip).");
      }

      const stagedPkg = JSON.parse(await readFile(stagedPkgPath, "utf8"));
      if (normalizeVersion(stagedPkg?.version)?.text !== info.latestVersion) {
        throw new Error(
          `Versão interna do pacote (${stagedPkg?.version || "desconhecida"}) diverge da release v${info.latestVersion}.`,
        );
      }

      // 4. Disparo do aplicador desacoplado com backup de rollback + reinício
      job.stage = "applying";
      job.stageLabel = `Aplicando v${info.latestVersion} com backup de segurança e reiniciando servidor...`;
      job.progress = 92;

      if (typeof onCompleted === "function") {
        await onCompleted({
          currentVersion: info.currentVersion,
          targetVersion: info.latestVersion,
          sha256: actualSha,
        });
      }

      spawnApplier({
        appRoot,
        stagingDir,
        rollbackDir,
        targetVersion: info.latestVersion,
        serverPid: process.pid,
        port,
        resultFile,
      });

      job.status = "restarting";
      job.stage = "restarting";
      job.stageLabel = `Reiniciando WDTECH Fiscal Manager na versão v${info.latestVersion}...`;
      job.progress = 98;
      job.finishedAt = new Date().toISOString();
    } catch (error) {
      if (stagingDir) await rm(stagingDir, { recursive: true, force: true }).catch(() => {});
      job.status = "failed";
      job.stage = "failed";
      job.error = error instanceof Error ? error.message : "Erro ao aplicar atualização.";
      job.stageLabel = job.error;
      job.finishedAt = new Date().toISOString();
    }
  })();

  return { ...job };
}
