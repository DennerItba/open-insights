import { execSync } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import http from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

import {
  getAnsgDashboard,
  getAnsgProductDetail,
  searchAnsgCest,
  searchAnsgIbsCbs,
  searchAnsgProducts,
  testAnsgConnection,
} from "./ansg.mjs";
import { hasProtectedPassword, loadProtectedPassword, saveProtectedPassword } from "./dpapi.mjs";
import { auditProductsWithLocalNcm, getNcmStatus, loadLocalNcm, searchLocalNcm, syncOfficialNcm } from "./ncm.mjs";
import { appendAuditLog, getDataDir, loadConfig, loadSession, readAuditLogs, saveConfig, saveSession } from "./store.mjs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const projectRoot = join(__dirname, "..");
const distDir = join(projectRoot, "dist");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
};

function getGitCommit() {
  try {
    return execSync("git rev-parse --short HEAD", { cwd: projectRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "local";
  }
}

async function getAppVersion() {
  try {
    const pkg = JSON.parse(await readFile(join(projectRoot, "package.json"), "utf8"));
    return pkg.version || "1.0.0";
  } catch {
    return "1.0.0";
  }
}

function sendJson(res, status, data) {
  if (res.writableEnded) return;
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store, no-cache, must-revalidate",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req, maxBytes = 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error("Corpo da requisição excede o limite permitido.");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function isLocalRequest(req) {
  const remote = req.socket.remoteAddress || "";
  return remote === "127.0.0.1" || remote === "::1" || remote === "::ffff:127.0.0.1";
}

async function resolveSavedAnsgParams(dataDir) {
  const config = await loadConfig(dataDir);
  const password = await loadProtectedPassword(dataDir);
  if (password === null) {
    throw new Error("Credencial PostgreSQL ainda não salva. Configure e salve a conexão em Configurações.");
  }
  return {
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password,
    sslMode: config.sslMode,
    companyId: config.companyId,
    companyName: config.companyName,
  };
}

async function getNcmIndex(dataDir) {
  try {
    const { catalog } = await loadLocalNcm(dataDir);
    return new Map(catalog.entries.map((entry) => [entry.code, entry]));
  } catch {
    return null;
  }
}

export function createFiscalServer({ dataDir = getDataDir(), staticDir = distDir } = {}) {
  const commit = getGitCommit();

  return http.createServer(async (req, res) => {
    if (!isLocalRequest(req)) {
      return sendJson(res, 403, { error: "Acesso permitido apenas em localhost (127.0.0.1)." });
    }

    const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
    const pathname = url.pathname;
    const method = (req.method || "GET").toUpperCase();

    try {
      // === API ROUTES ===
      if (pathname === "/api/health" && method === "GET") {
        const version = await getAppVersion();
        const config = await loadConfig(dataDir);
        const hasPassword = await hasProtectedPassword(dataDir);
        const ncm = await getNcmStatus(dataDir);
        return sendJson(res, 200, {
          ok: true,
          app: "WDTECH Fiscal Manager",
          subtitle: "Inteligência Tributária Nacional",
          slogan: "A tecnologia em suas mãos.",
          version,
          commit,
          ansgWriteEnabled: false,
          configured: Boolean(config.host && config.database && config.user && hasPassword && config.companyId),
          companyName: config.companyName,
          companyId: config.companyId,
          ncmAvailable: ncm.available,
        });
      }

      if (pathname === "/api/session" && method === "GET") {
        return sendJson(res, 200, await loadSession(dataDir));
      }

      if (pathname === "/api/session" && method === "POST") {
        const body = await readJsonBody(req);
        const next = await saveSession({ operatorName: body.operatorName, role: body.role }, dataDir);
        await appendAuditLog({
          category: "seguranca",
          action: "atualizar_perfil",
          message: `Perfil local atualizado para ${next.operatorName} (${next.role}).`,
        }, dataDir);
        return sendJson(res, 200, next);
      }

      if (pathname === "/api/config" && method === "GET") {
        const config = await loadConfig(dataDir);
        const hasPassword = await hasProtectedPassword(dataDir);
        return sendJson(res, 200, { ...config, hasSavedPassword: hasPassword });
      }

      if (pathname === "/api/ansg/test" && method === "POST") {
        const body = await readJsonBody(req);
        let password = typeof body.password === "string" ? body.password : "";
        if (!password && body.useSavedPassword) {
          const saved = await loadProtectedPassword(dataDir);
          if (saved !== null) password = saved;
        }
        const params = {
          host: body.host || "127.0.0.1",
          port: Number(body.port) || 5432,
          database: body.database || "ansg",
          user: body.user || "postgres",
          password,
          sslMode: body.sslMode || "disable",
        };
        const result = await testAnsgConnection(params);
        await appendAuditLog({
          category: "ansg",
          action: "testar_conexao",
          message: `Conexão somente leitura confirmada em ${params.host}:${params.port}/${result.database} (${result.companies.length} empresa(s)).`,
        }, dataDir);
        return sendJson(res, 200, result);
      }

      if (pathname === "/api/config/save" && method === "POST") {
        const body = await readJsonBody(req);
        const saved = await saveConfig({
          host: body.host,
          port: body.port,
          database: body.database,
          user: body.user,
          sslMode: body.sslMode,
          companyId: body.companyId,
          companyName: body.companyName,
          companyCnpj: body.companyCnpj,
        }, dataDir);

        if (typeof body.password === "string" && body.password.length > 0) {
          await saveProtectedPassword(dataDir, body.password);
        }
        const hasPassword = await hasProtectedPassword(dataDir);
        await appendAuditLog({
          category: "configuracao",
          action: "salvar_conexao",
          message: `Configuração salva para ${saved.host}:${saved.port}/${saved.database} · Empresa ${saved.companyName || saved.companyId || "não selecionada"}.`,
        }, dataDir);
        return sendJson(res, 200, { ok: true, config: { ...saved, hasSavedPassword: hasPassword } });
      }

      if (pathname === "/api/ansg/dashboard" && method === "GET") {
        const params = await resolveSavedAnsgParams(dataDir);
        const companyId = url.searchParams.get("companyId") || params.companyId;
        const data = await getAnsgDashboard(params, companyId);
        return sendJson(res, 200, data);
      }

      if (pathname === "/api/ansg/products" && method === "GET") {
        const params = await resolveSavedAnsgParams(dataDir);
        const companyId = url.searchParams.get("companyId") || params.companyId;
        const ncmByCode = await getNcmIndex(dataDir);
        const data = await searchAnsgProducts(params, companyId, {
          q: url.searchParams.get("q") || "",
          filter: url.searchParams.get("filter") || "todos",
          page: url.searchParams.get("page") || "1",
          pageSize: url.searchParams.get("pageSize") || "25",
        }, ncmByCode);
        return sendJson(res, 200, data);
      }

      const productMatch = pathname.match(/^\/api\/ansg\/products\/([0-9]+)$/);
      if (productMatch && method === "GET") {
        const params = await resolveSavedAnsgParams(dataDir);
        const companyId = url.searchParams.get("companyId") || params.companyId;
        const ncmByCode = await getNcmIndex(dataDir);
        const item = await getAnsgProductDetail(params, companyId, productMatch[1], ncmByCode);
        if (!item) return sendJson(res, 404, { error: "Produto não encontrado no ANSG." });
        return sendJson(res, 200, item);
      }

      if (pathname === "/api/ansg/cest" && method === "GET") {
        const params = await resolveSavedAnsgParams(dataDir);
        const items = await searchAnsgCest(params, url.searchParams.get("q") || "");
        return sendJson(res, 200, { items });
      }

      if (pathname === "/api/ansg/ibscbs" && method === "GET") {
        const params = await resolveSavedAnsgParams(dataDir);
        const data = await searchAnsgIbsCbs(params, {
          q: url.searchParams.get("q") || "",
          cst: url.searchParams.get("cst") || "",
        });
        return sendJson(res, 200, data);
      }

      if (pathname === "/api/fiscal/ncm/status" && method === "GET") {
        return sendJson(res, 200, await getNcmStatus(dataDir));
      }

      if (pathname === "/api/fiscal/ncm/sync" && method === "POST") {
        const result = await syncOfficialNcm(dataDir);
        await appendAuditLog({
          category: "ncm",
          action: "atualizar_tabela_oficial",
          message: `Tabela NCM oficial atualizada (${result.snapshot.count} códigos · ${result.published} · ${result.act}).`,
          meta: { sha256: result.snapshot.sha256 },
        }, dataDir);
        return sendJson(res, 200, { ok: true, ...result });
      }

      if (pathname === "/api/fiscal/ncm/search" && method === "GET") {
        const q = url.searchParams.get("q") || "";
        const limit = Number(url.searchParams.get("limit")) || 50;
        const result = await searchLocalNcm(q, limit, dataDir);
        return sendJson(res, 200, result);
      }

      if (pathname === "/api/fiscal/audit/batch" && method === "POST") {
        const body = await readJsonBody(req);
        const params = await resolveSavedAnsgParams(dataDir);
        const companyId = body.companyId || params.companyId;
        const page = Number(body.page) || 1;
        const pageSize = Math.min(Math.max(Number(body.pageSize) || 50, 1), 100);
        const filter = body.filter || "todos";
        const fetched = await searchAnsgProducts(params, companyId, { q: body.q || "", filter, page, pageSize }, null);
        const normalized = fetched.items.map((item) => ({
          id: item.id,
          description: item.descricao,
          ncm: item.ncm,
          gtin: item.ean,
          cest: item.cest,
          cst: item.cstIbsCbs,
          cClassTrib: item.cClassTrib,
        }));
        const report = await auditProductsWithLocalNcm(normalized, dataDir);
        await appendAuditLog({
          category: "auditoria",
          action: "auditar_lote",
          message: `Auditoria cadastral local executada em ${report.total} produto(s) da empresa ${companyId}.`,
        }, dataDir);
        return sendJson(res, 200, { ...report, totalEmpresa: fetched.total, page, pageSize });
      }

      if (pathname === "/api/logs" && method === "GET") {
        const limit = Number(url.searchParams.get("limit")) || 100;
        const logs = await readAuditLogs(limit, dataDir);
        return sendJson(res, 200, { logs });
      }

      if (pathname.startsWith("/api/")) {
        return sendJson(res, 404, { error: "Endpoint não encontrado." });
      }

      // === STATIC SPA SERVING ===
      const relPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      const safePath = normalize(join(staticDir, relPath));
      if (!safePath.startsWith(staticDir)) {
        return sendJson(res, 403, { error: "Acesso negado." });
      }
      let targetPath = safePath;
      try {
        const info = await stat(targetPath);
        if (!info.isFile()) targetPath = join(staticDir, "index.html");
      } catch {
        targetPath = join(staticDir, "index.html");
      }
      const content = await readFile(targetPath);
      const ext = extname(targetPath).toLowerCase();
      res.writeHead(200, {
        "content-type": MIME_TYPES[ext] || "application/octet-stream",
        "cache-control": ext === ".html" ? "no-store" : "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
      });
      res.end(content);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Erro interno no servidor local.";
      await appendAuditLog({
        level: "error",
        category: "api",
        action: `${method} ${pathname}`,
        status: "erro",
        message,
      }, dataDir);
      return sendJson(res, 500, { error: message });
    }
  });
}

// Start server when run directly
const isDirect = process.argv[1] && normalize(fileURLToPath(import.meta.url)) === normalize(process.argv[1]);
if (isDirect) {
  const port = Number(process.env.WDTECH_FISCAL_PORT) || 3170;
  const host = "127.0.0.1";
  const server = createFiscalServer();
  server.listen(port, host, () => {
    console.log(`WDTECH Fiscal Manager ativo em http://${host}:${port} (somente leitura no ANSG)`);
  });
  const shutdown = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
