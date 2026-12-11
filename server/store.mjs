import { appendFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";

export function getDataDir() {
  return process.env.WDTECH_FISCAL_DATA_DIR || join(process.env.LOCALAPPDATA || homedir(), "WDTECH", "Fiscal");
}

async function atomicWriteJson(filePath, value) {
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  const payload = JSON.stringify(value, null, 2);
  try {
    await writeFile(tmp, payload, { flag: "wx", mode: 0o600, encoding: "utf8" });
    await rename(tmp, filePath);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}

export function defaultConfig() {
  return {
    schemaVersion: 1,
    host: "127.0.0.1",
    port: 5432,
    database: "ansg",
    user: "postgres",
    sslMode: "disable",
    companyId: "",
    companyName: "",
    companyCnpj: "",
    updatedAt: null,
  };
}

export async function loadConfig(dataDir = getDataDir()) {
  const filePath = join(dataDir, "config.json");
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return {
      ...defaultConfig(),
      host: typeof parsed.host === "string" && parsed.host.trim() ? parsed.host.trim() : "127.0.0.1",
      port: Number.isInteger(Number(parsed.port)) && Number(parsed.port) >= 1 && Number(parsed.port) <= 65535
        ? Number(parsed.port) : 5432,
      database: typeof parsed.database === "string" && parsed.database.trim() ? parsed.database.trim() : "ansg",
      user: typeof parsed.user === "string" && parsed.user.trim() ? parsed.user.trim() : "postgres",
      sslMode: ["disable", "prefer", "require"].includes(parsed.sslMode) ? parsed.sslMode : "disable",
      companyId: typeof parsed.companyId === "string" ? parsed.companyId : "",
      companyName: typeof parsed.companyName === "string" ? parsed.companyName : "",
      companyCnpj: typeof parsed.companyCnpj === "string" ? parsed.companyCnpj : "",
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
    };
  } catch {
    return defaultConfig();
  }
}

export async function saveConfig(nextConfig, dataDir = getDataDir()) {
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const current = await loadConfig(dataDir);
  const merged = {
    schemaVersion: 1,
    host: String(nextConfig.host ?? current.host).trim() || "127.0.0.1",
    port: Number(nextConfig.port ?? current.port) || 5432,
    database: String(nextConfig.database ?? current.database).trim() || "ansg",
    user: String(nextConfig.user ?? current.user).trim() || "postgres",
    sslMode: ["disable", "prefer", "require"].includes(nextConfig.sslMode) ? nextConfig.sslMode : current.sslMode,
    companyId: String(nextConfig.companyId ?? current.companyId).trim(),
    companyName: String(nextConfig.companyName ?? current.companyName).trim(),
    companyCnpj: String(nextConfig.companyCnpj ?? current.companyCnpj).trim(),
    updatedAt: new Date().toISOString(),
  };
  await atomicWriteJson(join(dataDir, "config.json"), merged);
  return merged;
}

export const ROLE_PERMISSIONS = {
  administrador: {
    label: "ADMINISTRADOR",
    readAnsg: true,
    syncOfficialTables: true,
    runAudit: true,
    createProposal: true,
    approveProposal: true,
    executeUpdate: true,
    requestRevert: true,
    configureConnection: true,
    manageUsers: true,
    viewHistory: true,
    exportReports: true,
    writeAnsg: false,
  },
  analista_fiscal: {
    label: "ANALISTA FISCAL",
    readAnsg: true,
    syncOfficialTables: true,
    runAudit: true,
    createProposal: true,
    approveProposal: false,
    executeUpdate: false,
    requestRevert: false,
    configureConnection: false,
    manageUsers: false,
    viewHistory: true,
    exportReports: true,
    writeAnsg: false,
  },
  aprovador_fiscal: {
    label: "APROVADOR FISCAL",
    readAnsg: true,
    syncOfficialTables: false,
    runAudit: true,
    createProposal: false,
    approveProposal: true,
    executeUpdate: false,
    requestRevert: false,
    configureConnection: false,
    manageUsers: false,
    viewHistory: true,
    exportReports: true,
    writeAnsg: false,
  },
  operador_autorizado: {
    label: "OPERADOR AUTORIZADO",
    readAnsg: true,
    syncOfficialTables: true,
    runAudit: true,
    createProposal: false,
    approveProposal: false,
    executeUpdate: true,
    requestRevert: true,
    configureConnection: false,
    manageUsers: false,
    viewHistory: true,
    exportReports: true,
    writeAnsg: false,
  },
  auditor: {
    label: "AUDITOR",
    readAnsg: true,
    syncOfficialTables: false,
    runAudit: true,
    createProposal: false,
    approveProposal: false,
    executeUpdate: false,
    requestRevert: false,
    configureConnection: false,
    manageUsers: false,
    viewHistory: true,
    exportReports: true,
    writeAnsg: false,
  },
};

const VALID_ROLES = new Set(Object.keys(ROLE_PERMISSIONS));

function normalizeRole(raw) {
  if (VALID_ROLES.has(raw)) return raw;
  if (raw === "auditoria") return "analista_fiscal";
  if (raw === "leitura") return "auditor";
  return "administrador";
}

export async function loadSession(dataDir = getDataDir()) {
  const filePath = join(dataDir, "session.json");
  const defaultName = process.env.USERNAME || "Operador Local";
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    const role = normalizeRole(parsed.role);
    return {
      operatorName: typeof parsed.operatorName === "string" && parsed.operatorName.trim()
        ? parsed.operatorName.trim().slice(0, 80) : defaultName,
      role,
      roleLabel: ROLE_PERMISSIONS[role].label,
      permissions: { ...ROLE_PERMISSIONS[role] },
      ansgWritePolicy: "BLOQUEADO_PADRAO_ERP_WRITE_ENABLED_FALSE",
    };
  } catch {
    const role = "administrador";
    return {
      operatorName: defaultName,
      role,
      roleLabel: ROLE_PERMISSIONS[role].label,
      permissions: { ...ROLE_PERMISSIONS[role] },
      ansgWritePolicy: "BLOQUEADO_PADRAO_ERP_WRITE_ENABLED_FALSE",
    };
  }
}

export async function saveSession({ operatorName, role }, dataDir = getDataDir()) {
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const current = await loadSession(dataDir);
  const nextRole = role !== undefined ? normalizeRole(role) : current.role;
  const nextName = typeof operatorName === "string" && operatorName.trim()
    ? operatorName.trim().slice(0, 80) : current.operatorName;
  const saved = {
    operatorName: nextName,
    role: nextRole,
    updatedAt: new Date().toISOString(),
  };
  await atomicWriteJson(join(dataDir, "session.json"), saved);
  return loadSession(dataDir);
}

export async function appendAuditLog(entry, dataDir = getDataDir()) {
  try {
    const logsDir = join(dataDir, "logs");
    await mkdir(logsDir, { recursive: true, mode: 0o700 });
    const record = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      level: entry.level || "info",
      category: entry.category || "sistema",
      action: entry.action || "evento",
      status: entry.status || "ok",
      actor: entry.actor || process.env.USERNAME || "local",
      message: String(entry.message || "").slice(0, 500),
      meta: entry.meta && typeof entry.meta === "object" ? entry.meta : undefined,
    };
    await appendFile(join(logsDir, "audit.jsonl"), JSON.stringify(record) + "\n", {
      encoding: "utf8",
      mode: 0o600,
    });
    return record;
  } catch {
    return null;
  }
}

export async function readAuditLogs(limit = 100, dataDir = getDataDir()) {
  const filePath = join(dataDir, "logs", "audit.jsonl");
  try {
    const content = await readFile(filePath, "utf8");
    const lines = content.split(/\r?\n/).filter(Boolean);
    const slice = lines.slice(-Math.min(Math.max(Number(limit) || 100, 1), 500)).reverse();
    return slice.map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    }).filter(Boolean);
  } catch {
    return [];
  }
}
