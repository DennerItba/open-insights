import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getDataDir } from "./store.mjs";

const digest = (text) => createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");

export async function createMandatoryBackup(payload, dataDir = getDataDir()) {
  if (!payload || !payload.executionId || !payload.companyId || !Array.isArray(payload.records) || payload.records.length === 0) {
    throw new Error("Payload de backup obrigatório inválido ou sem registros afetados.");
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
