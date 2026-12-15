import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { hasProtectedPassword, loadProtectedPassword, protectSecret, saveProtectedPassword, unprotectSecret } from "./dpapi.mjs";
import { createFiscalServer } from "./index.mjs";
import { createAppUpdateChecker, parseSha256Checksum, startInAppUpdate } from "./app-updates.mjs";
import { getNcmStatus, searchLocalNcm, syncOfficialNcm } from "./ncm.mjs";
import { appendAuditLog, loadConfig, loadSession, readAuditLogs, saveConfig, saveSession } from "./store.mjs";

test("DPAPI protege e recupera senha sem armazenar texto claro no disco", { skip: process.platform !== "win32" }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-dpapi-"));
  try {
    const secret = "S3nh@Teste#2026!";
    const protectedText = await protectSecret(secret);
    assert.notEqual(protectedText, secret);
    assert.ok(!protectedText.includes(secret));
    assert.equal(await unprotectSecret(protectedText), secret);

    const filePath = await saveProtectedPassword(dir, secret);
    const onDisk = await readFile(filePath, "utf8");
    assert.ok(!onDisk.includes(secret));
    assert.equal(await hasProtectedPassword(dir), true);
    assert.equal(await loadProtectedPassword(dir), secret);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("store persiste configuração, perfil somente leitura e logs de auditoria", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-store-"));
  try {
    const initial = await loadConfig(dir);
    assert.equal(initial.host, "127.0.0.1");
    assert.equal(initial.port, 5432);
    assert.equal(initial.database, "ansg");

    const saved = await saveConfig({ host: "192.168.0.10", port: 5432, database: "ansg", user: "leitor_fiscal", companyId: "1", companyName: "Empresa Teste" }, dir);
    assert.equal(saved.host, "192.168.0.10");
    assert.equal(saved.companyId, "1");

    const reloaded = await loadConfig(dir);
    assert.equal(reloaded.user, "leitor_fiscal");
    assert.equal(reloaded.companyName, "Empresa Teste");

    const session = await saveSession({ operatorName: "Denner", role: "administrador" }, dir);
    assert.equal(session.operatorName, "Denner");
    assert.equal(session.permissions.writeAnsg, false);
    assert.match(session.ansgWritePolicy, /BLOQUEADO/);

    await appendAuditLog({ category: "teste", action: "validar", message: "Registro de auditoria" }, dir);
    const logs = await readAuditLogs(10, dir);
    assert.equal(logs.length, 1);
    assert.equal(logs[0].action, "validar");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("ncm sync valida formato, preserva versão anterior em falha e permite busca", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-ncm-"));
  try {
    const entries = Array.from({ length: 1005 }, (_, i) => {
      const code = String(10000000 + i).padStart(8, "0");
      return {
        Codigo: `${code.slice(0, 4)}.${code.slice(4, 6)}.${code.slice(6, 8)}`,
        Descricao: i === 0 ? "Arroz parboilizado tipo 1" : `Mercadoria sintetica ${i}`,
        Data_Inicio: "01/01/2026",
        Data_Fim: "31/12/9999",
        Tipo_Ato_Ini: "Resolução Gecex",
        Numero_Ato_Ini: "926",
        Ano_Ato_Ini: "2026",
      };
    });
    const payload = JSON.stringify({
      Data_Ultima_Atualizacao_NCM: "Vigente em 09/12/2026",
      Ato: "Resolução Gecex nº 926/2026",
      Nomenclaturas: entries,
    });

    const mockFetch = async () => new Response(payload, { status: 200, headers: { "content-type": "application/json" } });
    const synced = await syncOfficialNcm(dir, mockFetch);
    assert.equal(synced.snapshot.count, 1005);

    // Falha subsequente não pode destruir a versão anterior
    await assert.rejects(
      syncOfficialNcm(dir, async () => new Response("erro", { status: 503 })),
      /HTTP 503/,
    );
    const status = await getNcmStatus(dir);
    assert.equal(status.available, true);
    assert.equal(status.count, 1005);

    const found = await searchLocalNcm("arroz", 10, dir);
    assert.equal(found.results.length, 1);
    assert.equal(found.results[0].code, "10000000");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("servidor HTTP local responde endpoints de saúde, configuração, sessão e logs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-http-"));
  const server = createFiscalServer({
    dataDir: dir,
    appUpdateChecker: async (currentVersion) => ({
      currentVersion,
      latestVersion: "1.0.1",
      updateAvailable: true,
      message: "Existe uma atualização disponível",
      downloadUrl: "https://github.com/DennerItba/open-insights/releases/download/v1.0.1/WDTECH-Fiscal-Manager-Setup-1.0.1.exe",
      releaseUrl: "https://github.com/DennerItba/open-insights/releases/tag/v1.0.1",
      releaseNotes: "Correções e melhorias.",
      publishedAt: "2026-12-12T00:00:00Z",
      checkFailed: false,
    }),
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);
    assert.equal(health.app, "WDTECH Fiscal Manager");
    assert.equal(health.ansgWriteEnabled, false);

    const updateRes = await fetch(`${baseUrl}/api/app-update`);
    assert.equal(updateRes.status, 200);
    const update = await updateRes.json();
    assert.equal(update.updateAvailable, true);
    assert.equal(update.message, "Existe uma atualização disponível");
    assert.ok(update.downloadUrl.endsWith("WDTECH-Fiscal-Manager-Setup-1.0.1.exe"));

    const saveRes = await fetch(`${baseUrl}/api/config/save`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ host: "127.0.0.1", port: 5432, database: "ansg", user: "postgres", companyId: "1", companyName: "1 - Teste" }),
    });
    assert.equal(saveRes.status, 200);

    const cfgRes = await fetch(`${baseUrl}/api/config`);
    const cfg = await cfgRes.json();
    assert.equal(cfg.database, "ansg");
    assert.equal(cfg.companyId, "1");

    const logsRes = await fetch(`${baseUrl}/api/logs`);
    const logsBody = await logsRes.json();
    assert.ok(Array.isArray(logsBody.logs));
    assert.ok(logsBody.logs.length >= 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});


test("atualizador detecta versão superior publicada no GitHub e reutiliza o cache", async () => {
  let calls = 0;
  const release = {
    tag_name: "v1.2.0",
    draft: false,
    prerelease: false,
    html_url: "https://github.com/DennerItba/open-insights/releases/tag/v1.2.0",
    body: "Correções fiscais e melhorias.",
    published_at: "2026-12-12T00:00:00Z",
    assets: [{
      name: "WDTECH-Fiscal-Manager-Setup-1.2.0.exe",
      size: 123456,
      browser_download_url: "https://github.com/DennerItba/open-insights/releases/download/v1.2.0/WDTECH-Fiscal-Manager-Setup-1.2.0.exe",
    }],
  };
  const checker = createAppUpdateChecker({
    fetchImpl: async () => {
      calls += 1;
      return { ok: true, json: async () => release };
    },
    now: () => 1000,
  });

  const first = await checker("1.0.0");
  assert.equal(first.updateAvailable, true);
  assert.equal(first.message, "Existe uma atualização disponível");
  assert.equal(first.latestVersion, "1.2.0");
  assert.equal(first.assetSize, 123456);
  assert.ok(first.downloadUrl.includes("/releases/download/v1.2.0/"));

  const sameVersion = await checker("1.2.0");
  assert.equal(sameVersion.updateAvailable, false);
  assert.equal(calls, 1);

  const forced = await checker("1.0.0", { force: true });
  assert.equal(forced.updateAvailable, true);
  assert.equal(calls, 2);
});

test("atualizador trata 404 (sem release estável ainda) sem erro de conexão", async () => {
  const checker = createAppUpdateChecker({
    fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({ message: "Not Found" }) }),
  });
  const result = await checker("1.0.1");
  assert.equal(result.updateAvailable, false);
  assert.equal(result.noStableRelease, true);
  assert.equal(result.checkFailed, false);
});

test("atualizador não anuncia release sem instalador EXE correspondente", async () => {
  const checker = createAppUpdateChecker({
    fetchImpl: async () => ({
      ok: true,
      json: async () => ({
        tag_name: "v1.1.0",
        draft: false,
        prerelease: false,
        html_url: "https://github.com/DennerItba/open-insights/releases/tag/v1.1.0",
        assets: [],
      }),
    }),
  });
  const result = await checker("1.0.0");
  assert.equal(result.updateAvailable, false);
  assert.equal(result.downloadUrl, null);
});

test("atualização in-app: valida SHA-256, staging e bloqueia pacote adulterado", async () => {
  const { createHash } = await import("node:crypto");
  const { mkdir, writeFile } = await import("node:fs/promises");
  const dir = await mkdtemp(join(tmpdir(), "wdtech-inapp-"));
  const appRoot = join(dir, "app");
  const dataDir = join(dir, "data");
  try {
    await mkdir(join(appRoot, "scripts"), { recursive: true });
    await writeFile(join(appRoot, "scripts", "apply-app-update.ps1"), "# mock", "utf8");

    const zipBytes = Buffer.alloc(2048, 0x41);
    const validSha = createHash("sha256").update(zipBytes).digest("hex");
    assert.equal(
      parseSha256Checksum(`${validSha}  WDTECH-Fiscal-Manager-Update-1.2.0.zip\n`, "WDTECH-Fiscal-Manager-Update-1.2.0.zip"),
      validSha,
    );

    const makeChecker = (shaOverride) =>
      createAppUpdateChecker({
        fetchImpl: async () => ({
          ok: true,
          json: async () => ({
            tag_name: "v1.2.0",
            draft: false,
            prerelease: false,
            html_url: "https://github.com/DennerItba/open-insights/releases/tag/v1.2.0",
            body: "Atualização leve",
            published_at: "2026-12-15T00:00:00Z",
            assets: [
              {
                name: "WDTECH-Fiscal-Manager-Update-1.2.0.zip",
                size: zipBytes.length,
                digest: `sha256:${shaOverride}`,
                browser_download_url:
                  "https://github.com/DennerItba/open-insights/releases/download/v1.2.0/WDTECH-Fiscal-Manager-Update-1.2.0.zip",
              },
            ],
          }),
        }),
      });

    // 1. Pacote adulterado deve falhar na validação SHA-256 sem chamar spawnApplier
    let spawned = false;
    const badJob = startInAppUpdate({
      checker: makeChecker("0".repeat(64)),
      currentVersion: "1.0.1",
      appRoot,
      dataDir,
      fetchImpl: async () => new Response(zipBytes, { status: 200 }),
      extractZip: async () => {
        throw new Error("Não deveria extrair com SHA-256 inválido");
      },
      spawnApplier: () => {
        spawned = true;
      },
      allowGitRepo: true,
    });
    for (let i = 0; i < 40; i++) {
      const st = await (await import("./app-updates.mjs")).getInAppUpdateStatus(dataDir);
      if (st.job?.id === badJob.id && st.job.status !== "running") break;
      await new Promise((r) => setTimeout(r, 20));
    }
    const badStatus = await (await import("./app-updates.mjs")).getInAppUpdateStatus(dataDir);
    assert.equal(badStatus.job.status, "failed");
    assert.match(badStatus.job.error, /SHA-256/);
    assert.equal(spawned, false);

    // 2. Pacote íntegro passa SHA-256, valida staging e chama spawnApplier
    let spawnArgs = null;
    const okJob = startInAppUpdate({
      checker: makeChecker(validSha),
      currentVersion: "1.0.1",
      appRoot,
      dataDir,
      fetchImpl: async () => new Response(zipBytes, { status: 200 }),
      extractZip: async (_zip, dest) => {
        await mkdir(join(dest, "server"), { recursive: true });
        await mkdir(join(dest, "dist"), { recursive: true });
        await writeFile(join(dest, "package.json"), JSON.stringify({ version: "1.2.0" }), "utf8");
        await writeFile(join(dest, "server", "index.mjs"), "// ok", "utf8");
        await writeFile(join(dest, "dist", "index.html"), "<html></html>", "utf8");
      },
      spawnApplier: (args) => {
        spawnArgs = args;
      },
      allowGitRepo: true,
    });
    for (let i = 0; i < 40; i++) {
      const st = await (await import("./app-updates.mjs")).getInAppUpdateStatus(dataDir);
      if (st.job?.id === okJob.id && st.job.status !== "running") break;
      await new Promise((r) => setTimeout(r, 20));
    }
    const okStatus = await (await import("./app-updates.mjs")).getInAppUpdateStatus(dataDir);
    assert.equal(okStatus.job.status, "restarting");
    assert.equal(spawnArgs.targetVersion, "1.2.0");
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => {});
  }
});
