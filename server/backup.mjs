import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, statfs, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getDataDir } from "./store.mjs";

const digest = (text) => createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
const MIN_FREE_DISK_BYTES = 50 * 1024 * 1024; // 50 MiB mínimo obrigatório

export async function checkDiskSpace(dataDir = getDataDir(), minBytes = MIN_FREE_DISK_BYTES) {
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  try {
    const info = await statfs(dataDir);
    const freeBytes = Number(info.bavail) * Number(info.bsize);
    const totalBytes = Number(info.blocks) * Number(info.bsize);
    return {
      ok: freeBytes >= minBytes,
      freeBytes,
      totalBytes,
      freeMB: Math.round(freeBytes / (1024 * 1024)),
      totalMB: Math.round(totalBytes / (1024 * 1024)),
    };
  } catch {
    return { ok: true, freeBytes: null, totalBytes: null, freeMB: null, totalMB: null };
  }
}

export async function createMandatoryBackup(payload, dataDir = getDataDir()) {
  if (!payload || !payload.executionId || !payload.companyId || !Array.isArray(payload.records) || payload.records.length === 0) {
    throw new Error("Payload de backup obrigatório inválido ou sem registros afetados.");
  }
  const disk = await checkDiskSpace(dataDir);
  if (!disk.ok) {
    throw new Error(`Espaço em disco insuficiente para backup obrigatório (${disk.freeMB} MB livres).`);
  }
  const dir = join(dataDir, "backups");
  await mkdir(dir, { recursive: true, mode: 0o700 });

  const body = {
    schemaVersion: 1,
    executionId: String(payload.executionId),
    companyId: String(payload.companyId),
    approvalId: String(payload.approvalId || ""),
    actor: String(payload.actor || process.env.USERNAME || "local"),
    legalBasis: String(payload.legalBasis || ""),
    ruleVersion: String(payload.ruleVersion || ""),
    createdAt: new Date().toISOString(),
    operationType: payload.operationType || "atualizacao",
    records: payload.records.map((r) => ({
      productId: String(r.productId),
      table: String(r.table),
      primaryKey: r.primaryKey,
      field: String(r.field),
      beforeValue: r.beforeValue ?? null,
      afterValue: r.afterValue ?? null,
      ...(r.beforeIdNcm !== undefined ? { beforeIdNcm: r.beforeIdNcm } : {}),
      ...(r.afterIdNcm !== undefined ? { afterIdNcm: r.afterIdNcm } : {}),
      ...(r.createdTbNcmId !== undefined ? { createdTbNcmId: r.createdTbNcmId } : {}),
      ...(r.idGradeTrib !== undefined ? { idGradeTrib: String(r.idGradeTrib) } : {}),
      ...(r.idGradeTribAliq !== undefined ? { idGradeTribAliq: String(r.idGradeTribAliq) } : {}),
      ...(r.beforeCstId !== undefined ? { beforeCstId: r.beforeCstId } : {}),
      ...(r.beforeClassTribId !== undefined ? { beforeClassTribId: r.beforeClassTribId } : {}),
      ...(r.afterCstId !== undefined ? { afterCstId: r.afterCstId } : {}),
      ...(r.afterClassTribId !== undefined ? { afterClassTribId: r.afterClassTribId } : {}),
      ...(r.sharedProductsCount !== undefined ? { sharedProductsCount: Number(r.sharedProductsCount) } : {}),
      ...(Array.isArray(r.sharedCompanies) ? { sharedCompanies: r.sharedCompanies.map(String) } : {}),
    })),
    result: payload.result || "backup_criado",
  };

  const canonical = JSON.stringify(body, null, 2);
  const sha256 = digest(canonical);
  const envelope = { sha256, body };
  const filePath = join(dir, `exec-${body.executionId}.json`);
  const tmp = `${filePath}.${randomUUID()}.tmp`;

  try {
    await writeFile(tmp, JSON.stringify(envelope, null, 2), { flag: "wx", mode: 0o600, encoding: "utf8" });
    await rename(tmp, filePath);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }

  return { filePath, sha256, executionId: body.executionId, recordCount: body.records.length, createdAt: body.createdAt };
}

export async function verifyBackupIntegrity(executionId, dataDir = getDataDir()) {
  const safeId = String(executionId || "").replace(/[^a-zA-Z0-9_-]/g, "");
  if (!safeId) throw new Error("Identificador de execução inválido.");
  const filePath = join(dataDir, "backups", `exec-${safeId}.json`);
  const raw = await readFile(filePath, "utf8");
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed.sha256 !== "string" || !parsed.body) {
    throw new Error("Arquivo de backup corrompido ou incompleto.");
  }
  const recomputed = digest(JSON.stringify(parsed.body, null, 2));
  if (recomputed !== parsed.sha256) {
    throw new Error("Falha de integridade SHA-256 no backup obrigatório. Operação bloqueada.");
  }
  return { valid: true, sha256: parsed.sha256, body: parsed.body };
}

export async function listBackups(companyId, dataDir = getDataDir()) {
  const dir = join(dataDir, "backups");
  try {
    const files = await readdir(dir);
    const list = [];
    for (const f of files) {
      if (!f.startsWith("exec-") || !f.endsWith(".json")) continue;
      try {
        const raw = await readFile(join(dir, f), "utf8");
        const parsed = JSON.parse(raw);
        if (companyId && String(parsed.body?.companyId) !== String(companyId)) continue;
        const recomputed = digest(JSON.stringify(parsed.body, null, 2));
        list.push({
          executionId: parsed.body.executionId,
          companyId: parsed.body.companyId,
          approvalId: parsed.body.approvalId,
          actor: parsed.body.actor,
          legalBasis: parsed.body.legalBasis,
          ruleVersion: parsed.body.ruleVersion,
          operationType: parsed.body.operationType,
          createdAt: parsed.body.createdAt,
          recordCount: parsed.body.records?.length ?? 0,
          records: parsed.body.records ?? [],
          sha256: parsed.sha256,
          integrityValid: recomputed === parsed.sha256,
        });
      } catch {
        // skip unreadable file
      }
    }
    return list.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  } catch {
    return [];
  }
}
