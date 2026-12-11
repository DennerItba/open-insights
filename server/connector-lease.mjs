import { createHash, timingSafeEqual } from "node:crypto";

export const DEFAULT_LEASE_MS = 120_000;

// O cadastro e o hash são provisionados pelo administrador, nunca pelo heartbeat.
export function acceptConnectorHeartbeat(record, heartbeat, { now = Date.now(), leaseMs = DEFAULT_LEASE_MS, allowTemporaryTunnel = false } = {}) {
  if (!record || record.revoked || typeof record.installationId !== "string" ||
      heartbeat?.installationId !== record.installationId ||
      typeof heartbeat.token !== "string" || !/^[a-f0-9]{64}$/i.test(heartbeat.token) ||
      typeof record.tokenHash !== "string" || !/^[a-f0-9]{64}$/i.test(record.tokenHash)) {
    throw new Error("Conector não autorizado.");
  }
  const expected = Buffer.from(record.tokenHash, "hex");
  const actual = createHash("sha256").update(heartbeat.token, "utf8").digest();
  if (!timingSafeEqual(expected, actual)) throw new Error("Conector não autorizado.");

  let url;
  try { url = new URL(heartbeat.publicUrl); } catch { throw new Error("Endereço externo inválido."); }
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
      url.pathname !== "/" || url.search || url.hash) throw new Error("Endereço externo inválido.");
  const namedHost = typeof record.authorizedHostname === "string" &&
    record.authorizedHostname.toLowerCase() === url.hostname;
  const temporary = allowTemporaryTunnel && /^[a-z0-9-]+\.trycloudflare\.com$/.test(url.hostname);
  if (!namedHost && !temporary) throw new Error("Endereço externo não autorizado.");
  if (!Number.isFinite(now) || !Number.isFinite(leaseMs) || leaseMs <= 0 || leaseMs > 600_000) {
    throw new Error("Validade inválida.");
  }
  return { ...record, publicUrl: url.origin, lastSeenAt: now, expiresAt: now + leaseMs };
}

// Exposição pública mínima. Nunca retorna o hash do token nem os dados fiscais.
export function resolveConnectorLease(record, now = Date.now()) {
  if (!record || record.revoked || !record.publicUrl ||
      !Number.isFinite(record.expiresAt) || !Number.isFinite(now) || now >= record.expiresAt) return null;
  return { publicUrl: record.publicUrl, expiresAt: record.expiresAt };
}
