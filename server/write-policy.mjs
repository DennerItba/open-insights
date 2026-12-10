import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { getDataDir } from "./store.mjs";

const execFileAsync = promisify(execFile);

const PG_BIN_CANDIDATES = [
  "C:\\Program Files\\PostgreSQL\\17\\bin",
  "C:\\Program Files\\PostgreSQL\\16\\bin",
  "C:\\Program Files\\PostgreSQL\\15\\bin",
  "C:\\Program Files\\PostgreSQL\\14\\bin",
];

async function findPgTool(exeName) {
  for (const dir of PG_BIN_CANDIDATES) {
    const candidate = join(dir, exeName);
    try {
      await stat(candidate);
      return candidate;
    } catch {
      // continue
    }
  }
  return exeName;
}

export function defaultWritePolicy() {
  return {
    schemaVersion: 1,
    enabled: false,
    authorizedFingerprint: "",
    authorizedClusterId: "",
    authorizedDatabase: "",
    authorizedCompanyId: "",
    verifiedBackupPath: "",
    verifiedBackupAt: null,
    verifiedBackupTocEntries: 0,
    enabledBy: null,
    enabledAt: null,
    updatedAt: null,
  };
}

export async function loadWritePolicy(dataDir = getDataDir()) {
  try {
    const raw = await readFile(join(dataDir, "write-policy.json"), "utf8");
    const parsed = JSON.parse(raw);
    return { ...defaultWritePolicy(), ...parsed };
  } catch {
    return defaultWritePolicy();
  }
}

async function saveWritePolicy(policy, dataDir = getDataDir()) {
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const filePath = join(dataDir, "write-policy.json");
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(policy, null, 2), { flag: "wx", mode: 0o600, encoding: "utf8" });
    await rename(tmp, filePath);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
  return policy;
}

export async function findLatestPgBackup(dataDir = getDataDir()) {
  const dir = join(dataDir, "pg-backups");
  try {
    const files = await readdir(dir);
    const dumps = [];
    for (const f of files) {
      if (!f.endsWith(".dump")) continue;
      const fullPath = join(dir, f);
      const info = await stat(fullPath);
      dumps.push({ fileName: f, fullPath, sizeMB: Number((info.size / (1024 * 1024)).toFixed(2)), mtime: info.mtime.toISOString() });
    }
    dumps.sort((a, b) => b.mtime.localeCompare(a.mtime));
    return dumps[0] ?? null;
  } catch {
    return null;
  }
}

export async function verifyOrCreatePgBackup(connParams, { forceNew = false, dataDir = getDataDir() } = {}) {
  const backupDir = join(dataDir, "pg-backups");
  await mkdir(backupDir, { recursive: true, mode: 0o700 });
  const pgRestore = await findPgTool("pg_restore.exe");

  let target = !forceNew ? await findLatestPgBackup(dataDir) : null;

  if (!target) {
    const pgDump = await findPgTool("pg_dump.exe");
    const dumpFile = join(backupDir, `ansg-fiscal-${new Date().toISOString().replace(/[:.]/g, "-")}.dump`);
    await execFileAsync(
      pgDump,
      [
        "-h", connParams.host, "-p", String(connParams.port), "-U", connParams.user, "-d", connParams.database, "-Fc",
        "-t", "public.eq_prod",
        "-t", "public.eq_prod_com",
        "-t", "public.eq_prod_ean",
        "-t", "public.tb_ncm",
        "-t", "public.tb_cest",
        "-t", "public.fs_grade_trib",
        "-t", "public.fs_grade_trib_aliq",
        "-t", "public.tb_cst_ibs_cbs",
        "-t", "public.tb_classtrib",
        "-f", dumpFile,
      ],
      { env: { ...process.env, PGPASSWORD: connParams.password }, windowsHide: true, timeout: 120_000, maxBuffer: 10 * 1024 * 1024 },
    );
    const info = await stat(dumpFile);
    target = {
      fileName: dumpFile.split(/[\\/]/).pop(),
      fullPath: dumpFile,
      sizeMB: Number((info.size / (1024 * 1024)).toFixed(2)),
      mtime: info.mtime.toISOString(),
    };
  }

  const { stdout } = await execFileAsync(pgRestore, ["--list", target.fullPath], {
    windowsHide: true,
    timeout: 30_000,
    maxBuffer: 20 * 1024 * 1024,
  });
  const tocEntries = stdout.split(/\r?\n/).filter((l) => l && !l.startsWith(";")).length;
  if (tocEntries < 9) {
    throw new Error("Backup PostgreSQL inválido ou incompleto na verificação do pg_restore.");
  }

  const current = await loadWritePolicy(dataDir);
  await saveWritePolicy(
    {
      ...current,
      verifiedBackupPath: target.fullPath,
      verifiedBackupAt: new Date().toISOString(),
      verifiedBackupTocEntries: tocEntries,
      updatedAt: new Date().toISOString(),
    },
    dataDir,
  );

  return {
    ok: true,
    dumpFile: target.fullPath,
    sizeMB: target.sizeMB,
    mtime: target.mtime,
    tocEntries,
    restorableVerified: true,
  };
}

export async function enableWritePolicy({ identity, companyId, actor, role, dataDir = getDataDir() }) {
  if (role !== "administrador") {
    throw new Error("Permissão negada: apenas perfil ADMINISTRADOR pode ativar a gravação fiscal.");
  }
  if (!identity?.fingerprint || !identity?.clusterId) {
    throw new Error("Identidade do banco e do cluster PostgreSQL não confirmada.");
  }
  const latestBackup = await findLatestPgBackup(dataDir);
  if (!latestBackup) {
    throw new Error("Backup PostgreSQL verificável não encontrado. Execute 'Verificar backup' antes de ativar a gravação.");
  }
  const current = await loadWritePolicy(dataDir);
  const now = new Date().toISOString();
  return saveWritePolicy(
    {
      ...current,
      enabled: true,
      authorizedFingerprint: identity.fingerprint,
      authorizedClusterId: identity.clusterId,
      authorizedDatabase: identity.database,
      authorizedCompanyId: String(companyId || ""),
      verifiedBackupPath: current.verifiedBackupPath || latestBackup.fullPath,
      verifiedBackupAt: current.verifiedBackupAt || latestBackup.mtime,
      enabledBy: String(actor || "administrador"),
      enabledAt: now,
      updatedAt: now,
    },
    dataDir,
  );
}

export async function disableWritePolicy({ dataDir = getDataDir() } = {}) {
  const current = await loadWritePolicy(dataDir);
  return saveWritePolicy(
    {
      ...current,
      enabled: false,
      updatedAt: new Date().toISOString(),
    },
    dataDir,
  );
}
