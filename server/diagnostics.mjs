import { checkDiskSpace, listBackups } from "./backup.mjs";
import { getCentralTablesSummary } from "./central-catalog.mjs";
import { hasProtectedPassword } from "./dpapi.mjs";
import { isErpWriteEnabled } from "./erp-writer.mjs";
import { getNcmStatus } from "./ncm.mjs";
import { getRtcCatalogStatus } from "./rtc-catalog.mjs";
import { getOfficialSourcesStatus } from "./sources.mjs";
import { getDataDir, loadConfig, loadSession, readAuditLogs } from "./store.mjs";
import { loadUpdateConfig } from "./update-engine.mjs";
import { loadWritePolicy } from "./write-policy.mjs";

export async function runSystemDiagnostics({ dataDir = getDataDir(), appVersion = "1.0.0", commit = "local", checkSources = false } = {}) {
  const [config, hasPassword, session, disk, backups, ncm, rtc, tables, updateConfig, logs, sources, writePolicy] = await Promise.all([
    loadConfig(dataDir),
    hasProtectedPassword(dataDir),
    loadSession(dataDir),
    checkDiskSpace(dataDir),
    listBackups(undefined, dataDir),
    getNcmStatus(dataDir),
    getRtcCatalogStatus(dataDir),
    getCentralTablesSummary(dataDir),
    loadUpdateConfig(dataDir),
    readAuditLogs(50, dataDir),
    checkSources ? getOfficialSourcesStatus({ force: true }) : getOfficialSourcesStatus({ force: false }),
    loadWritePolicy(dataDir),
  ]);
  const writeEnabled = isErpWriteEnabled() || Boolean(writePolicy.enabled && writePolicy.authorizedFingerprint);

  const corruptedBackups = backups.filter((b) => !b.integrityValid);
  const recentErrors = logs.filter((l) => l.status === "erro" || l.level === "error").slice(0, 10);
  const sourcesUp = sources.sources.filter((s) => s.availability === "disponivel").length;
  const sourcesDown = sources.sources.filter((s) => s.availability === "indisponivel").length;

  const checks = [
    { id: "backend", label: "Serviço Backend Local (127.0.0.1)", ok: true, detail: `Ativo · v${appVersion} (${commit})` },
    { id: "dpapi", label: "Proteção de Credenciais (Windows DPAPI)", ok: process.platform === "win32", detail: hasPassword ? "Credencial cifrada salva via DPAPI" : "Nenhuma senha salva (pronto para configurar)" },
    { id: "ansg", label: "Configuração PostgreSQL ANSG", ok: Boolean(config.host && config.database && config.companyId && hasPassword), detail: `${config.host}:${config.port}/${config.database} · Empresa ${config.companyName || config.companyId || "não selecionada"}` },
    { id: "ncm", label: "Base Oficial NCM (Classif)", ok: Boolean(ncm.available), detail: ncm.available ? `${ncm.count} códigos · ${ncm.published}` : "Não sincronizada" },
    { id: "disk", label: "Espaço em Disco (Base Auxiliar)", ok: disk.ok, detail: disk.freeMB !== null ? `${disk.freeMB.toLocaleString("pt-BR")} MB livres` : "Indisponível" },
    { id: "backups", label: "Integridade SHA-256 dos Backups", ok: corruptedBackups.length === 0, detail: `${backups.length} backup(s) · ${corruptedBackups.length} corrompido(s)` },
    { id: "write_gate", label: "Controle de Gravação ANSG", ok: true, detail: writeEnabled ? `AUTORIZADO EXCLUSIVAMENTE PARA ${writePolicy.authorizedFingerprint || "BASE DE TESTES"}` : "BLOQUEADO POR SEGURANÇA (ERP_WRITE_ENABLED=false)" },
  ];

  return {
    checkedAt: new Date().toISOString(),
    appVersion,
    mitVersion: "2.0.0-MIT-Reforma",
    auxiliaryDbVersion: "schema-v1-local-sha256",
    commit,
    backendStatus: "online",
    writeMode: writeEnabled ? "gravacao_controlada" : "somente_leitura",
    erpWriteEnabled: writeEnabled,
    connection: {
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.user,
      hasSavedPassword: hasPassword,
      companyId: config.companyId,
      companyName: config.companyName,
    },
    session: {
      operatorName: session.operatorName,
      role: session.role,
      roleLabel: session.roleLabel,
      permissions: session.permissions,
    },
    disk,
    backups: {
      total: backups.length,
      corrupted: corruptedBackups.length,
    },
    tables: {
      totalMonitoradas: tables.totalMonitoradas,
      operacionais: tables.operacionais,
      atualizadas: tables.atualizadas,
      ncmCount: ncm.count || 0,
      rtcCount: rtc.totalCount || 0,
    },
    sources: {
      total: sources.sources.length,
      available: sourcesUp,
      unavailable: sourcesDown,
    },
    lastUpdateAt: updateConfig.lastRunAt,
    nextUpdateAt: updateConfig.nextRunAt,
    recentErrors,
    checks,
    overallHealthy: checks.filter((c) => c.id !== "ansg").every((c) => c.ok),
  };
}
