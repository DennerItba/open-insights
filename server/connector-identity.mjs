import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import { join } from "node:path";

import { getDataDir } from "./store.mjs";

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

function sha256Hex(value) {
  return createHash("sha256").update(String(value), "utf8").digest("hex");
}

/**
 * Garante que cada instalação Windows possua um identificador exclusivo (installationId)
 * e um segredo de pareamento (connectorToken) para operação multiservidor / frontend Vercel.
 */
export async function ensureConnectorIdentity(dataDir = getDataDir()) {
  const filePath = join(dataDir, "connector-identity.json");
  try {
    const parsed = JSON.parse(await readFile(filePath, "utf8"));
    if (parsed.installationId && parsed.connectorTokenHash) {
      return parsed;
    }
  } catch {
    // Nova instalação: provisionar identidade exclusiva
  }

  const now = new Date().toISOString();
  const rawToken = randomBytes(32).toString("hex");
  const identity = {
    schemaVersion: 1,
    installationId: randomUUID(),
    connectorLabel: os.hostname() || "Servidor-ANSG",
    connectorTokenHash: sha256Hex(rawToken),
    connectorTokenPreview: `${rawToken.slice(0, 6)}…${rawToken.slice(-4)}`,
    allowedOrigins: [],
    createdAt: now,
    updatedAt: now,
  };
  await atomicWriteJson(filePath, identity);
  return { ...identity, newlyGeneratedToken: rawToken };
}

export async function getPublicConnectorIdentity(dataDir = getDataDir()) {
  const id = await ensureConnectorIdentity(dataDir);
  return {
    installationId: id.installationId,
    connectorLabel: id.connectorLabel,
    connectorTokenPreview: id.connectorTokenPreview,
    allowedOrigins: Array.isArray(id.allowedOrigins) ? id.allowedOrigins : [],
    createdAt: id.createdAt,
    updatedAt: id.updatedAt,
  };
}

export async function rotateConnectorToken(dataDir = getDataDir()) {
  const current = await ensureConnectorIdentity(dataDir);
  const rawToken = randomBytes(32).toString("hex");
  const next = {
    ...current,
    connectorTokenHash: sha256Hex(rawToken),
    connectorTokenPreview: `${rawToken.slice(0, 6)}…${rawToken.slice(-4)}`,
    updatedAt: new Date().toISOString(),
  };
  delete next.newlyGeneratedToken;
  await atomicWriteJson(join(dataDir, "connector-identity.json"), next);
  return {
    installationId: next.installationId,
    connectorToken: rawToken,
    connectorTokenPreview: next.connectorTokenPreview,
    updatedAt: next.updatedAt,
  };
}

export async function updateConnectorSettings({ connectorLabel, allowedOrigins }, dataDir = getDataDir()) {
  const current = await ensureConnectorIdentity(dataDir);
  const next = {
    ...current,
    connectorLabel:
      typeof connectorLabel === "string" && connectorLabel.trim()
        ? connectorLabel.trim().slice(0, 80)
        : current.connectorLabel,
    allowedOrigins: Array.isArray(allowedOrigins)
      ? allowedOrigins
          .map((o) => String(o || "").trim().replace(/\/+$/, ""))
          .filter((o) => /^https?:\/\/[^/\s]+$/i.test(o))
          .slice(0, 20)
      : current.allowedOrigins || [],
    updatedAt: new Date().toISOString(),
  };
  delete next.newlyGeneratedToken;
  await atomicWriteJson(join(dataDir, "connector-identity.json"), next);
  return getPublicConnectorIdentity(dataDir);
}

export async function verifyConnectorToken(presentedToken, dataDir = getDataDir()) {
  if (typeof presentedToken !== "string" || presentedToken.trim().length < 16) {
    return false;
  }
  const current = await ensureConnectorIdentity(dataDir);
  const expected = Buffer.from(current.connectorTokenHash, "hex");
  const actual = Buffer.from(sha256Hex(presentedToken.trim()), "hex");
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

export function isAllowedCorsOrigin(origin, allowedOrigins = []) {
  if (!origin) return false;
  const clean = String(origin).trim().replace(/\/+$/, "");
  // Somente os portais oficiais; outras origens exigem autorização explícita da instalação.
  if (["https://wdtechfiscal-five.vercel.app", "https://wdtech-fiscal.vercel.app"].includes(clean)) return true;
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(clean)) return true;
  return allowedOrigins.includes(clean);
}
