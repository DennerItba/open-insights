import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

import { syncIbgeMunicipios, syncOfficialNcm } from "./central-catalog.mjs";
import { defaultNcmPreflightPolicy, normalizeNcmPreflightPolicy } from "./ncm-preflight.mjs";
import { createNotification } from "./notifications.mjs";
import { ensureRtcCatalogFresh, syncOfficialRtcFromRfb } from "./rtc-catalog.mjs";
import { getOfficialSourcesStatus } from "./sources.mjs";
import { appendAuditLog, getDataDir } from "./store.mjs";

const execFileAsync = promisify(execFile);

export function defaultUpdateConfig(dataDir = getDataDir()) {
  return {
    schemaVersion: 1,
    autoUpdateEnabled: true,
    dailyTime: "07:00",
    checkOnStartup: false,
    runWithWindows: false,
    timeoutMs: 45_000,
    maxRetries: 2,
    notificationsEnabled: true,
    retentionPolicy: "manter_todas_versoes",
    dataDir,
    enabledSources: ["ncm", "ibs_cbs", "municipios_ibge", "fontes_oficiais"],
    sourceFrequencies: {
      ncm: "diaria",
      ibs_cbs: "diaria",
      municipios_ibge: "semanal",
      fontes_oficiais: "diaria",
    },
    ncmPreflightPolicy: defaultNcmPreflightPolicy(),
    lastRunAt: null,
    nextRunAt: null,
  };
}

export function computeNextRunIso(dailyTime = "07:00", now = new Date()) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(dailyTime || "07:00"));
  const hh = m ? Math.min(23, Number(m[1])) : 7;
  const mm = m ? Math.min(59, Number(m[2])) : 0;
  const next = new Date(now);
  next.setHours(hh, mm, 0, 0);
  if (next.getTime() <= now.getTime()) {
    next.setDate(next.getDate() + 1);
  }
  return next.toISOString();
}

export async function loadUpdateConfig(dataDir = getDataDir()) {
  const base = defaultUpdateConfig(dataDir);
  try {
    const raw = await readFile(join(dataDir, "update-config.json"), "utf8");
    const parsed = JSON.parse(raw);
    const merged = {
      ...base,
      ...parsed,
      dataDir,
    };
    // Garante migração automática de instalações anteriores para incluir IBS/CBS direto da RFB
    if (
      Array.isArray(merged.enabledSources) &&
      !merged.enabledSources.includes("ibs_cbs") &&
      parsed.ibsCbsAutoSyncExplicitlyDisabled !== true
    ) {
      merged.enabledSources = [...merged.enabledSources, "ibs_cbs"];
    }
    merged.ncmPreflightPolicy = normalizeNcmPreflightPolicy(parsed.ncmPreflightPolicy);
    merged.nextRunAt = merged.autoUpdateEnabled ? computeNextRunIso(merged.dailyTime) : null;
    return merged;
  } catch {
    base.nextRunAt = base.autoUpdateEnabled ? computeNextRunIso(base.dailyTime) : null;
    return base;
  }
}

async function applyWindowsStartup(enabled, launcherPath) {
  if (process.platform !== "win32") return { applied: false, reason: "não_windows" };
  const key = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
  const valueName = "WDTECHFiscalManager";
  try {
    if (enabled && launcherPath) {
      await execFileAsync("reg.exe", ["add", key, "/v", valueName, "/t", "REG_SZ", "/d", `wscript.exe "${launcherPath}"`, "/f"], {
        windowsHide: true,
        timeout: 8000,
      });
      return { applied: true, enabled: true };
    }
    await execFileAsync("reg.exe", ["delete", key, "/v", valueName, "/f"], {
      windowsHide: true,
      timeout: 8000,
    }).catch(() => {});
    return { applied: true, enabled: false };
  } catch (error) {
    return { applied: false, error: error instanceof Error ? error.message : "Falha ao atualizar inicialização do Windows." };
  }
}

export async function saveUpdateConfig(next, { dataDir = getDataDir(), launcherPath = "" } = {}) {
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const current = await loadUpdateConfig(dataDir);
  const updated = {
    ...current,
    autoUpdateEnabled: next.autoUpdateEnabled !== undefined ? Boolean(next.autoUpdateEnabled) : current.autoUpdateEnabled,
    dailyTime: typeof next.dailyTime === "string" && /^\d{2}:\d{2}$/.test(next.dailyTime) ? next.dailyTime : current.dailyTime,
    checkOnStartup: next.checkOnStartup !== undefined ? Boolean(next.checkOnStartup) : current.checkOnStartup,
    runWithWindows: next.runWithWindows !== undefined ? Boolean(next.runWithWindows) : current.runWithWindows,
    timeoutMs: Number(next.timeoutMs) >= 5000 && Number(next.timeoutMs) <= 120_000 ? Number(next.timeoutMs) : current.timeoutMs,
    notificationsEnabled: next.notificationsEnabled !== undefined ? Boolean(next.notificationsEnabled) : current.notificationsEnabled,
    enabledSources: Array.isArray(next.enabledSources) ? next.enabledSources.map(String) : current.enabledSources,
    ibsCbsAutoSyncExplicitlyDisabled: Array.isArray(next.enabledSources)
      ? !next.enabledSources.map(String).includes("ibs_cbs")
      : Boolean(current.ibsCbsAutoSyncExplicitlyDisabled),
    sourceFrequencies: next.sourceFrequencies && typeof next.sourceFrequencies === "object" ? next.sourceFrequencies : current.sourceFrequencies,
    ncmPreflightPolicy: normalizeNcmPreflightPolicy(next.ncmPreflightPolicy ?? current.ncmPreflightPolicy),
    lastRunAt: next.lastRunAt !== undefined ? next.lastRunAt : current.lastRunAt,
  };
  updated.nextRunAt = updated.autoUpdateEnabled ? computeNextRunIso(updated.dailyTime) : null;

  if (next.runWithWindows !== undefined && next.runWithWindows !== current.runWithWindows && launcherPath) {
    await applyWindowsStartup(updated.runWithWindows, launcherPath);
  }

  const filePath = join(dataDir, "update-config.json");
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(updated, null, 2), { flag: "wx", mode: 0o600, encoding: "utf8" });
    await rename(tmp, filePath);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
  return updated;
}

const updateJobs = new Map();
let activeRunId = null;

async function runWithRetry(fn, maxRetries, isCancelled) {
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (isCancelled()) throw new Error("Atualização cancelada pelo operador.");
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

export function startUpdateRun({ targets = ["ncm", "ibs_cbs", "municipios_ibge", "fontes_oficiais"], dataDir = getDataDir(), fetchImpl = fetch } = {}) {
  if (activeRunId && updateJobs.get(activeRunId)?.status === "running") {
    throw new Error("Já existe uma atualização em andamento. Aguarde a conclusão ou cancele a atual.");
  }

  const id = randomUUID();
  const list = Array.isArray(targets) && targets.length ? targets : ["ncm", "ibs_cbs", "municipios_ibge", "fontes_oficiais"];
  const job = {
    id,
    status: "running",
    cancelled: false,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    totalSteps: list.length,
    completedSteps: 0,
    progress: 0,
    currentTarget: list[0] || null,
    results: [],
  };

  updateJobs.set(id, job);
  activeRunId = id;

  void (async () => {
    const cfg = await loadUpdateConfig(dataDir);
    const maxRetries = Math.min(Math.max(Number(cfg.maxRetries) || 1, 0), 3);

    for (const target of list) {
      if (job.cancelled) {
        job.status = "cancelled";
        break;
      }
      job.currentTarget = target;
      const started = Date.now();
      try {
        let detail = "";
        let count = 0;
        if (target === "ncm") {
          const res = await runWithRetry(() => syncOfficialNcm(dataDir, fetchImpl), maxRetries, () => job.cancelled);
          count = res.snapshot.count;
          detail = `${count.toLocaleString("pt-BR")} códigos · ${res.published}`;
          if (cfg.notificationsEnabled) {
            await createNotification({
              type: "alteracao_ncm",
              title: "Tabela NCM Oficial sincronizada",
              message: `${detail} (${res.act})`,
              priority: "baixa",
              tributo: "NCM",
              dedupeKey: `ncm:${res.snapshot.sha256}`,
            }, dataDir);
          }
        } else if (target === "ibs_cbs" || target === "cst_ibscbs" || target === "cclasstrib") {
          const res = await runWithRetry(
            () => syncOfficialRtcFromRfb({ dataDir, fetchImpl, allowLocalFallback: true }),
            maxRetries,
            () => job.cancelled,
          );
          count = res.snapshot.totalCount;
          const origem = res.origin === "rfb_online" ? "RFB Online" : "RFB Local (offline)";
          detail = `${res.snapshot.cstCount} CSTs · ${res.snapshot.cClassTribCount} cClassTribs · ${res.version} (${origem})`;
          if (cfg.notificationsEnabled && res.diff?.changed) {
            await createNotification({
              type: "nova_tabela_disponivel",
              title: "Tabelas oficiais IBS/CBS atualizadas da Receita Federal",
              message: `${detail}${res.description ? ` — ${res.description}` : ""}`,
              priority: "media",
              tributo: "IBS/CBS",
              dedupeKey: `ibs_cbs:${res.snapshot.sha256}`,
            }, dataDir);
          }
        } else if (target === "municipios_ibge") {
          const res = await runWithRetry(() => syncIbgeMunicipios(dataDir, fetchImpl), maxRetries, () => job.cancelled);
          count = res.snapshot.count;
          detail = `${count.toLocaleString("pt-BR")} municípios (IBGE cMun)`;
          if (cfg.notificationsEnabled) {
            await createNotification({
              type: "nova_tabela_disponivel",
              title: "Tabela de Municípios IBGE sincronizada",
              message: `${detail} · SHA-256 ${res.snapshot.sha256.slice(0, 12)}…`,
              priority: "baixa",
              tributo: "IBS Municipal",
              dedupeKey: `ibge:${res.snapshot.sha256}`,
            }, dataDir);
          }
        } else if (target === "fontes_oficiais") {
          const res = await runWithRetry(() => getOfficialSourcesStatus({ force: true, fetchImpl }), 0, () => job.cancelled);
          const up = res.sources.filter((s) => s.availability === "disponivel").length;
          const down = res.sources.filter((s) => s.availability === "indisponivel").length;
          count = res.sources.length;
          detail = `${up} disponíveis, ${down} indisponíveis de ${count} fontes`;
          if (down > 0 && cfg.notificationsEnabled) {
            await createNotification({
              type: "fonte_indisponivel",
              title: `${down} fonte(s) governamental(is) indisponível(is)`,
              message: "Verifique a Central Governamental para detalhes de disponibilidade HTTP.",
              priority: "alta",
              tributo: "Geral",
              dedupeKey: `sources-down:${new Date().toISOString().slice(0, 10)}`,
            }, dataDir);
          }
        } else {
          detail = "Fonte requer importação assistida pela interface.";
        }

        job.results.push({ target, status: "ok", count, detail, durationMs: Date.now() - started });
      } catch (error) {
        const msg = error instanceof Error ? error.message : "Falha na atualização";
        job.results.push({ target, status: "erro", count: 0, detail: msg, durationMs: Date.now() - started });
        if (cfg.notificationsEnabled) {
          await createNotification({
            type: "fonte_indisponivel",
            title: `Falha ao atualizar fonte: ${target}`,
            message: `${msg}. A última versão válida local foi preservada.`,
            priority: "alta",
            tributo: target.toUpperCase(),
            dedupeKey: `sync-err:${target}:${new Date().toISOString().slice(0, 10)}`,
          }, dataDir);
        }
      }

      job.completedSteps += 1;
      job.progress = Math.round((job.completedSteps / job.totalSteps) * 100);
    }

    if (!job.cancelled) {
      job.status = job.results.some((r) => r.status === "erro") ? "completed_with_errors" : "completed";
    }
    job.finishedAt = new Date().toISOString();
    job.currentTarget = null;
    if (activeRunId === id) activeRunId = null;

    await saveUpdateConfig({ lastRunAt: job.finishedAt }, { dataDir }).catch(() => {});
    await appendAuditLog({
      category: "central",
      action: "executar_atualizacao",
      status: job.status === "completed" ? "ok" : "erro",
      message: `Sincronização da Central (${list.join(", ")}) finalizada com status ${job.status}.`,
    }, dataDir);
  })();

  return { id: job.id, status: job.status, totalSteps: job.totalSteps };
}

export function getUpdateRun(id) {
  return updateJobs.get(id) ?? null;
}

export function cancelUpdateRun(id) {
  const job = updateJobs.get(id);
  if (!job) return null;
  job.cancelled = true;
  if (job.status === "running") job.status = "cancelled";
  job.finishedAt = new Date().toISOString();
  if (activeRunId === id) activeRunId = null;
  return job;
}

export function startBackgroundScheduler(dataDir = getDataDir()) {
  let lastTriggerDay = "";

  // Verificação automática inicial (não bloqueante) para manter tabelas IBS/CBS atualizadas direto da Receita Federal
  const bootTimer = setTimeout(async () => {
    try {
      const cfg = await loadUpdateConfig(dataDir);
      if (!cfg.autoUpdateEnabled) return;
      if (!Array.isArray(cfg.enabledSources) || !cfg.enabledSources.includes("ibs_cbs")) return;
      const synced = await ensureRtcCatalogFresh({ dataDir, maxAgeMs: 24 * 60 * 60 * 1000 });
      if (!synced.skipped && synced.ok) {
        await appendAuditLog(
          {
            category: "reforma",
            action: "sincronizar_rtc_rfb_automatico",
            message: `Tabelas IBS/CBS sincronizadas automaticamente direto da Receita Federal (${synced.snapshot.cstCount} CSTs, ${synced.snapshot.cClassTribCount} cClassTribs · ${synced.version}).`,
            meta: { sha256: synced.snapshot.sha256, origin: synced.origin },
          },
          dataDir,
        );
        if (cfg.notificationsEnabled && synced.diff?.changed) {
          await createNotification(
            {
              type: "nova_tabela_disponivel",
              title: "Tabelas IBS/CBS sincronizadas direto da Receita Federal",
              message: `${synced.snapshot.cstCount} CSTs e ${synced.snapshot.cClassTribCount} cClassTribs (${synced.version}).`,
              priority: "media",
              tributo: "IBS/CBS",
              dedupeKey: `ibs_cbs:${synced.snapshot.sha256}`,
            },
            dataDir,
          );
        }
      }
    } catch {
      // Silencioso na inicialização — preserva última versão local válida
    }
  }, 3000);
  bootTimer.unref();

  const timer = setInterval(async () => {
    try {
      const cfg = await loadUpdateConfig(dataDir);
      if (!cfg.autoUpdateEnabled) return;
      const now = new Date();
      const dayKey = now.toISOString().slice(0, 10);
      const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      if (hhmm === cfg.dailyTime && lastTriggerDay !== dayKey) {
        lastTriggerDay = dayKey;
        startUpdateRun({ targets: cfg.enabledSources, dataDir });
      }
    } catch {
      // resilient scheduler
    }
  }, 60_000);
  timer.unref();
  return () => {
    clearTimeout(bootTimer);
    clearInterval(timer);
  };
}
