import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { getDataDir } from "./store.mjs";

const execFileAsync = promisify(execFile);

const DEFAULT_REMOTE_CONFIG = {
  schemaVersion: 1,
  lanAccessEnabled: true,
  requireAuth: true,
  externalTunnelEnabled: false,
  autoStartWindows: true,
  updatedAt: null,
};

async function atomicWriteJson(filePath, data) {
  await mkdir(join(filePath, ".."), { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(data, null, 2), { flag: "wx", mode: 0o600, encoding: "utf8" });
    await rename(tmp, filePath);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}

export async function loadRemoteAccessConfig(dataDir = getDataDir()) {
  try {
    const parsed = JSON.parse(await readFile(join(dataDir, "remote-access.json"), "utf8"));
    return { ...DEFAULT_REMOTE_CONFIG, ...parsed };
  } catch {
    return { ...DEFAULT_REMOTE_CONFIG };
  }
}

export async function saveRemoteAccessConfig(patch, dataDir = getDataDir()) {
  const current = await loadRemoteAccessConfig(dataDir);
  const next = {
    ...current,
    lanAccessEnabled: patch.lanAccessEnabled !== undefined ? Boolean(patch.lanAccessEnabled) : current.lanAccessEnabled,
    requireAuth: patch.requireAuth !== undefined ? Boolean(patch.requireAuth) : current.requireAuth,
    externalTunnelEnabled:
      patch.externalTunnelEnabled !== undefined ? Boolean(patch.externalTunnelEnabled) : current.externalTunnelEnabled,
    autoStartWindows: patch.autoStartWindows !== undefined ? Boolean(patch.autoStartWindows) : current.autoStartWindows,
    updatedAt: new Date().toISOString(),
  };
  await atomicWriteJson(join(dataDir, "remote-access.json"), next);
  return next;
}

export function getLocalNetworkUrls(port = 3170) {
  const ifaces = os.networkInterfaces();
  const lanIps = [];
  for (const [name, entries] of Object.entries(ifaces)) {
    if (!Array.isArray(entries)) continue;
    for (const addr of entries) {
      if (addr.family !== "IPv4" || addr.internal) continue;
      if (addr.address.startsWith("169.254.")) continue;
      lanIps.push({ interface: name, ip: addr.address, url: `http://${addr.address}:${port}` });
    }
  }
  return {
    localhostUrl: `http://127.0.0.1:${port}`,
    lan: lanIps,
    primaryLanUrl: lanIps[0]?.url || null,
  };
}

export async function findCloudflaredBinary(dataDir = getDataDir()) {
  const candidates = [
    join(dataDir, "bin", "cloudflared.exe"),
    "C:\\Program Files\\cloudflared\\cloudflared.exe",
    "C:\\Program Files (x86)\\cloudflared\\cloudflared.exe",
  ];
  for (const c of candidates) {
    try {
      await access(c);
      return c;
    } catch {
      // continua
    }
  }
  return null;
}

export function createTunnelManager({ port = 3170, dataDir = getDataDir() } = {}) {
  let child = null;
  let publicUrl = null;
  let status = "stopped"; // stopped | starting | running | error
  let lastError = null;
  let startedAt = null;

  async function start() {
    if (child && (status === "running" || status === "starting")) {
      return getStatus();
    }
    const bin = await findCloudflaredBinary(dataDir);
    if (!bin) {
      status = "error";
      lastError = "Binário cloudflared.exe não encontrado em %LOCALAPPDATA%\\WDTECH\\Fiscal\\bin.";
      throw new Error(lastError);
    }

    status = "starting";
    lastError = null;
    publicUrl = null;

    return new Promise((resolve, reject) => {
      let settled = false;
      const proc = spawn(bin, ["tunnel", "--url", `http://127.0.0.1:${port}`, "--no-autoupdate"], {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
      child = proc;

      const handleOutput = (chunk) => {
        const text = chunk.toString("utf8");
        const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
        if (match && !publicUrl) {
          publicUrl = match[0];
          status = "running";
          startedAt = new Date().toISOString();
          if (!settled) {
            settled = true;
            resolve(getStatus());
          }
        }
      };

      proc.stdout?.on("data", handleOutput);
      proc.stderr?.on("data", handleOutput);

      proc.on("error", (err) => {
        status = "error";
        lastError = err.message;
        child = null;
        if (!settled) {
          settled = true;
          reject(err);
        }
      });

      proc.on("exit", (code) => {
        if (child === proc) {
          child = null;
          if (status !== "stopped") {
            status = "stopped";
            publicUrl = null;
          }
        }
        if (!settled) {
          settled = true;
          reject(new Error(`Túnel HTTPS encerrado antes de obter endereço (código ${code ?? "desconhecido"}).`));
        }
      });

      setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(getStatus());
        }
      }, 15_000);
    });
  }

  function stop() {
    status = "stopped";
    publicUrl = null;
    startedAt = null;
    if (child) {
      try {
        child.kill();
      } catch {
        // ignore
      }
      child = null;
    }
    return getStatus();
  }

  function getStatus() {
    return { status, publicUrl, startedAt, lastError };
  }

  return { start, stop, getStatus };
}

export async function configureWindowsAutoStart(enable, launcherPath) {
  if (process.platform !== "win32") {
    return { supported: false, enabled: false };
  }
  const key = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
  const valueName = "WDTECHFiscalManager";
  try {
    if (enable) {
      const target = launcherPath || join(process.env.LOCALAPPDATA || "", "Programs", "WDTECH Fiscal Manager", "WDTECH-Fiscal-Manager.vbs");
      await execFileAsync("reg.exe", ["add", key, "/v", valueName, "/t", "REG_SZ", "/d", `wscript.exe "${target}"`, "/f"], {
        windowsHide: true,
      });
      return { supported: true, enabled: true, command: `wscript.exe "${target}"` };
    } else {
      await execFileAsync("reg.exe", ["delete", key, "/v", valueName, "/f"], { windowsHide: true }).catch(() => {});
      return { supported: true, enabled: false };
    }
  } catch (err) {
    return { supported: true, enabled: false, error: err instanceof Error ? err.message : "Erro ao configurar inicialização." };
  }
}

export async function checkWindowsAutoStart() {
  if (process.platform !== "win32") return { supported: false, enabled: false };
  try {
    const { stdout } = await execFileAsync(
      "reg.exe",
      ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", "WDTECHFiscalManager"],
      { windowsHide: true },
    );
    return { supported: true, enabled: stdout.includes("WDTECHFiscalManager") };
  } catch {
    return { supported: true, enabled: false };
  }
}
