import http from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { acceptConnectorHeartbeat, resolveConnectorLease } from "./connector-lease.mjs";

const validCode = /^[A-Z0-9]{8,32}$/;
const tokenHashPattern = /^[a-f0-9]{64}$/i;

export function createConnectorRegistry({ records, portalOrigin, allowTemporaryTunnel = false, clock = Date.now } = {}) {
  if (!Array.isArray(records) || !portalOrigin || new URL(portalOrigin).origin !== portalOrigin ||
      !/^https:\/\//.test(portalOrigin)) throw new Error("Configuração do registro inválida.");
  const byId = new Map();
  const byCode = new Map();
  for (const input of records) {
    if (!input || typeof input.installationId !== "string" || !input.installationId ||
        typeof input.companyCode !== "string" || !validCode.test(input.companyCode) ||
        typeof input.tokenHash !== "string" || !tokenHashPattern.test(input.tokenHash) ||
        byId.has(input.installationId) || byCode.has(input.companyCode)) throw new Error("Cadastro inválido ou duplicado.");
    // Endereços e validade jamais são restaurados de um arquivo de provisionamento.
    const record = { installationId: input.installationId, companyCode: input.companyCode,
      tokenHash: input.tokenHash, authorizedHostname: input.authorizedHostname, revoked: input.revoked === true };
    byId.set(record.installationId, record);
    byCode.set(record.companyCode, record.installationId);
  }
  function heartbeat(body) {
    const record = byId.get(body?.installationId);
    const updated = acceptConnectorHeartbeat(record, body, { now: clock(), allowTemporaryTunnel });
    byId.set(record.installationId, updated);
    return { expiresAt: updated.expiresAt };
  }
  function resolve(code) {
    if (typeof code !== "string" || !validCode.test(code)) return null;
    return resolveConnectorLease(byId.get(byCode.get(code)), clock());
  }
  return { heartbeat, resolve, portalOrigin };
}

async function readJson(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] || "")) throw new Error("Formato inválido.");
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4096) throw new Error("Corpo excede limite.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function createRegistryServer(options) {
  const registry = createConnectorRegistry(options);
  // Limite global simples para a instância de testes; limitar também por IP no proxy de produção.
  let windowStart = 0;
  let count = 0;
  return http.createServer({ requestTimeout: 10000, headersTimeout: 5000 }, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Vary", "Origin");
    const send = (status, data) => {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify(data));
    };
    const now = Date.now();
    if (now - windowStart >= 60000) { windowStart = now; count = 0; }
    if (++count > 600) return send(429, { error: "Limite temporário." });
    const origin = req.headers.origin;
    if (origin && origin !== registry.portalOrigin) return send(403, { error: "Origem não autorizada." });
    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", registry.portalOrigin);
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    }
    if (req.method === "OPTIONS" && req.url === "/v1/resolve" && origin) { res.writeHead(204); return res.end(); }
    if (req.method === "GET" && req.url === "/health") return send(200, { ok: true });
    if (req.method !== "POST" || !["/v1/heartbeat", "/v1/resolve"].includes(req.url)) return send(404, { error: "Rota inexistente." });
    let body;
    try { body = await readJson(req); } catch { return send(400, { error: "Solicitação inválida." }); }
    if (req.url === "/v1/heartbeat") {
      if (origin) return send(403, { error: "Operação exclusiva do conector." });
      try { return send(200, registry.heartbeat(body)); }
      catch { return send(403, { error: "Conector não autorizado." }); }
    }
    const lease = registry.resolve(body?.companyCode);
    return lease ? send(200, lease) : send(404, { error: "Servidor não disponível." });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const configPath = process.env.WDTECH_REGISTRY_CONFIG;
  if (!configPath) throw new Error("Defina WDTECH_REGISTRY_CONFIG para um arquivo protegido fora do Git.");
  const config = JSON.parse(await readFile(configPath, "utf8"));
  const server = createRegistryServer({ ...config, allowTemporaryTunnel: process.env.WDTECH_REGISTRY_LAB === "1" });
  server.listen(Number(process.env.WDTECH_REGISTRY_PORT) || 3180, "127.0.0.1");
}
