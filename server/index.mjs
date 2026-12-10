import { execSync } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import http from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

import {
  getAnsgCestByNcm,
  getAnsgDashboard,
  getAnsgProductDetail,
  searchAnsgCest,
  searchAnsgIbsCbs,
  searchAnsgProducts,
  testAnsgConnection,
} from "./ansg.mjs";
import { inspectAnsgFiscalCatalog } from "./ansg-catalog.mjs";
import {
  cancelMassAuditJob,
  getActiveMassAuditJob,
  getMassAuditJobView,
  loadPersistedCompanyAudit,
  startMassAuditJob,
} from "./audit-jobs.mjs";
import { CONFAZ_CEST_SEGMENTS, importLocalCestCatalog, loadLocalCestCatalog, matchCestForNcm } from "./cest.mjs";
import { hasProtectedPassword, loadProtectedPassword, saveProtectedPassword } from "./dpapi.mjs";
import { analyzeProductWithMit } from "./mit.mjs";
import {
  auditProductsWithLocalNcm,
  diffNcmVersions,
  getNcmHierarchy,
  getNcmStatus,
  listNcmVersions,
  loadLocalNcm,
  searchLocalNcm,
  syncOfficialNcm,
} from "./ncm.mjs";
import {
  COMMERCIAL_SEGMENTS,
  COMPANY_REGIMES,
  evaluateReformaAudit,
  LEGAL_BASE,
  TAX_TREATMENTS,
  TRANSITION_SCHEDULE,
} from "./reforma-tributaria.mjs";
import { getRtcCatalogStatus, importRtcCatalog, listRtcVersions, loadLocalRtcCatalog } from "./rtc-catalog.mjs";
import { simulateReformaTax } from "./simulator.mjs";
import { getOfficialSourcesStatus } from "./sources.mjs";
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

      if (pathname === "/api/fiscal/ncm/hierarchy" && method === "GET") {
        const code = url.searchParams.get("code") || "";
        return sendJson(res, 200, await getNcmHierarchy(code, dataDir));
      }

      if (pathname === "/api/fiscal/ncm/versions" && method === "GET") {
        const versions = await listNcmVersions(dataDir);
        return sendJson(res, 200, { versions });
      }

      if (pathname === "/api/fiscal/ncm/diff" && method === "GET") {
        const base = url.searchParams.get("base") || "";
        const target = url.searchParams.get("target") || "";
        const diff = await diffNcmVersions(base, target, dataDir);
        return sendJson(res, 200, diff);
      }

      if (pathname === "/api/sources" && method === "GET") {
        const force = url.searchParams.get("refresh") === "1";
        return sendJson(res, 200, await getOfficialSourcesStatus({ force }));
      }

      if (pathname === "/api/fiscal/cest/lookup" && method === "GET") {
        const ncm = url.searchParams.get("ncm") || "";
        const localCatalog = await loadLocalCestCatalog(dataDir);
        let ansgRows = [];
        try {
          const params = await resolveSavedAnsgParams(dataDir);
          if (ncm.trim()) ansgRows = await getAnsgCestByNcm(params, ncm);
        } catch {
          // ANSG optional for CEST lookup
        }
        const match = matchCestForNcm(ncm, localCatalog, ansgRows);
        return sendJson(res, 200, {
          ...match,
          segments: CONFAZ_CEST_SEGMENTS,
          localCatalog: localCatalog
            ? { count: localCatalog.count, act: localCatalog.act, importedAt: localCatalog.importedAt, sha256: localCatalog.sha256 }
            : null,
        });
      }

      if (pathname === "/api/fiscal/cest/import" && method === "POST") {
        const body = await readJsonBody(req, 12 * 1024 * 1024);
        const imported = await importLocalCestCatalog(body.entries, { act: body.act, source: body.source }, dataDir);
        await appendAuditLog({
          category: "cest",
          action: "importar_base_cest",
          message: `Base local CEST importada (${imported.count} registros · ${imported.act}).`,
          meta: { sha256: imported.sha256 },
        }, dataDir);
        return sendJson(res, 200, { ok: true, count: imported.count, sha256: imported.sha256, act: imported.act });
      }

      if (pathname === "/api/mit/analyze" && method === "POST") {
        const body = await readJsonBody(req);
        const referenceDate =
          typeof body.referenceDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.referenceDate)
            ? body.referenceDate
            : new Date().toISOString().slice(0, 10);

        let ncmCatalog = null;
        let ncmHierarchy = null;
        let ncmSnapshot = null;
        try {
          const loaded = await loadLocalNcm(dataDir);
          ncmCatalog = loaded.catalog;
          ncmHierarchy = loaded.hierarchy;
          ncmSnapshot = loaded.snapshot;
        } catch {
          // handled transparently as fonte_indisponivel
        }

        const cestLocalCatalog = await loadLocalCestCatalog(dataDir);
        let product = body.product && typeof body.product === "object" ? { ...body.product } : null;
        let matchedProducts = [];
        let ansgCestRows = [];

        if (!product && typeof body.query === "string" && body.query.trim()) {
          const term = body.query.trim();
          const digits = term.replace(/\D/g, "");
          let ansgParams = null;
          try {
            ansgParams = await resolveSavedAnsgParams(dataDir);
          } catch {
            // allow offline/manual MIT analysis when ANSG is not connected
          }

          if (ansgParams && ansgParams.companyId) {
            try {
              const found = await searchAnsgProducts(ansgParams, ansgParams.companyId, { q: term, page: 1, pageSize: 10 }, null);
              matchedProducts = found.items;
              if (found.items.length > 0) {
                product = found.items[0];
              }
            } catch {
              // fallback to structural analysis
            }
          }

          if (!product) {
            const isGtinLike = /^(?:\d{8}|\d{12,14})$/.test(digits) && term.replace(/\s/g, "") === digits;
            const isNcmLike = /^(?:\d{8}|\d{4}\.\d{2}\.\d{2})$/.test(term);
            product = {
              id: isGtinLike ? `EAN:${digits}` : isNcmLike ? `NCM:${digits}` : "CONSULTA_MANUAL",
              descricao: !isGtinLike && !isNcmLike ? term : "",
              ean: isGtinLike ? digits : "",
              ncm: isNcmLike ? digits : "",
              cest: "",
              cstIbsCbs: "",
              cClassTrib: "",
            };
          }
        }

        if (!product) {
          return sendJson(res, 400, { error: "Informe um termo de pesquisa (código, EAN, NCM ou descrição) ou um objeto product." });
        }

        const ncmDigits = String(product.ncm || "").replace(/\D/g, "");
        if (ncmDigits.length >= 2) {
          try {
            const ansgParams = await resolveSavedAnsgParams(dataDir);
            ansgCestRows = await getAnsgCestByNcm(ansgParams, ncmDigits);
          } catch {
            // optional
          }
        }

        const analysis = analyzeProductWithMit({
          product,
          ncmCatalog,
          ncmHierarchy,
          ncmSnapshot,
          cestLocalCatalog,
          ansgCestRows,
          referenceDate,
        });

        await appendAuditLog({
          category: "mit",
          action: "analise_fiscal",
          message: `MIT analisou "${analysis.produto.id || body.query || "consulta"}" -> ${analysis.classificacaoLabel}.`,
        }, dataDir);

        return sendJson(res, 200, {
          ...analysis,
          matchedProducts: matchedProducts.map((p) => ({
            id: p.id,
            descricao: p.descricao,
            ean: p.ean,
            ncm: p.ncm,
            cest: p.cest,
          })),
        });
      }

      if (pathname === "/api/audit/jobs" && method === "POST") {
        const params = await resolveSavedAnsgParams(dataDir);
        const companyId = params.companyId;
        if (!companyId) return sendJson(res, 400, { error: "Selecione uma empresa em Configurações antes de iniciar a auditoria em massa." });
        let ncmCatalog = null;
        let ncmSnapshot = null;
        try {
          const loaded = await loadLocalNcm(dataDir);
          ncmCatalog = loaded.catalog;
          ncmSnapshot = loaded.snapshot;
        } catch {
          // allow mass audit even without NCM loaded, flagging accordingly
        }
        const cestLocalCatalog = await loadLocalCestCatalog(dataDir);
        const started = startMassAuditJob({
          companyId,
          ncmCatalog,
          ncmSnapshot,
          cestLocalCatalog,
          dataDir,
          fetchPage: (page, pageSize) => searchAnsgProducts(params, companyId, { filter: "todos", page, pageSize }, null),
        });
        return sendJson(res, 202, started);
      }

      if (pathname === "/api/audit/latest" && method === "GET") {
        const cfg = await loadConfig(dataDir);
        if (!cfg.companyId) return sendJson(res, 200, { available: false, job: null });
        const saved = await loadPersistedCompanyAudit(cfg.companyId, dataDir);
        if (!saved) return sendJson(res, 200, { available: false, job: null });
        const view = getMassAuditJobView(saved, {
          filter: url.searchParams.get("filter") || "todos",
          q: url.searchParams.get("q") || "",
          page: Number(url.searchParams.get("page")) || 1,
          pageSize: Number(url.searchParams.get("pageSize")) || 25,
        });
        return sendJson(res, 200, { available: true, job: view });
      }

      const jobGetMatch = pathname.match(/^\/api\/audit\/jobs\/([a-f0-9-]+)$/);
      if (jobGetMatch && method === "GET") {
        const cfg = await loadConfig(dataDir);
        const job = getActiveMassAuditJob(jobGetMatch[1], cfg.companyId || undefined);
        if (!job) return sendJson(res, 404, { error: "Tarefa de auditoria não encontrada para a empresa atual." });
        const view = getMassAuditJobView(job, {
          filter: url.searchParams.get("filter") || "todos",
          q: url.searchParams.get("q") || "",
          page: Number(url.searchParams.get("page")) || 1,
          pageSize: Number(url.searchParams.get("pageSize")) || 25,
        });
        return sendJson(res, 200, view);
      }

      const jobCancelMatch = pathname.match(/^\/api\/audit\/jobs\/([a-f0-9-]+)\/cancel$/);
      if (jobCancelMatch && method === "POST") {
        const cancelled = cancelMassAuditJob(jobCancelMatch[1]);
        if (!cancelled) return sendJson(res, 404, { error: "Tarefa de auditoria não encontrada." });
        return sendJson(res, 200, cancelled);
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

      if (pathname === "/api/reforma/overview" && method === "GET") {
        const rtcStatus = await getRtcCatalogStatus(dataDir);
        return sendJson(res, 200, {
          legalBase: LEGAL_BASE,
          schedule: TRANSITION_SCHEDULE,
          treatments: TAX_TREATMENTS,
          segments: COMMERCIAL_SEGMENTS,
          regimes: Object.values(COMPANY_REGIMES),
          rtcStatus,
        });
      }

      if (pathname === "/api/rtc/status" && method === "GET") {
        return sendJson(res, 200, await getRtcCatalogStatus(dataDir));
      }

      if (pathname === "/api/rtc/versions" && method === "GET") {
        return sendJson(res, 200, { versions: await listRtcVersions(dataDir) });
      }

      if (pathname === "/api/rtc/catalog" && method === "GET") {
        const q = (url.searchParams.get("q") || "").trim().toLowerCase();
        const cst = (url.searchParams.get("cst") || "").trim();
        try {
          const { snapshot, catalog } = await loadLocalRtcCatalog(dataDir);
          const classtribs = (catalog.classtribs || []).filter((item) => {
            if (cst && item.cst !== cst) return false;
            if (q) {
              return (
                item.cClassTrib.includes(q) ||
                item.nome.toLowerCase().includes(q) ||
                item.descricao.toLowerCase().includes(q) ||
                item.lc214.toLowerCase().includes(q)
              );
            }
            return true;
          });
          return sendJson(res, 200, {
            available: true,
            snapshot,
            csts: catalog.csts || [],
            classtribs: classtribs.slice(0, 120),
            totalClassTribs: classtribs.length,
          });
        } catch {
          return sendJson(res, 200, { available: false, snapshot: null, csts: [], classtribs: [], totalClassTribs: 0 });
        }
      }

      if (pathname === "/api/rtc/import" && method === "POST") {
        const body = await readJsonBody(req, 16 * 1024 * 1024);
        const imported = await importRtcCatalog(body, {
          source: body.source || "Portal Nacional NF-e (importação local)",
          version: body.version || "IT 2025.002",
          publishedAt: body.publishedAt,
        }, dataDir);
        await appendAuditLog({
          category: "reforma",
          action: "importar_tabela_rtc",
          message: `Tabela oficial IBS/CBS importada (${imported.snapshot.cstCount} CSTs, ${imported.snapshot.cClassTribCount} cClassTribs · ${imported.snapshot.version}).`,
          meta: { sha256: imported.snapshot.sha256 },
        }, dataDir);
        return sendJson(res, 200, { ok: true, snapshot: imported.snapshot });
      }

      if (pathname === "/api/rtc/sync-ansg" && method === "POST") {
        const params = await resolveSavedAnsgParams(dataDir);
        const raw = await searchAnsgIbsCbs(params, { q: "", cst: "" });
        if (!raw.available) {
          return sendJson(res, 404, { error: "Tabelas tb_cst_ibs_cbs e tb_classtrib não encontradas nesta instância do ANSG." });
        }
        const imported = await importRtcCatalog(
          { csts: raw.csts, classtribs: raw.classtribs },
          { source: "ERP ANSG (public.tb_cst_ibs_cbs / public.tb_classtrib — leitura)", version: "ANSG-RO" },
          dataDir,
        );
        await appendAuditLog({
          category: "reforma",
          action: "sincronizar_rtc_ansg",
          message: `Catálogo CST/cClassTrib versionado a partir do ANSG (${imported.snapshot.cstCount} CSTs, ${imported.snapshot.cClassTribCount} cClassTribs).`,
          meta: { sha256: imported.snapshot.sha256 },
        }, dataDir);
        return sendJson(res, 200, { ok: true, snapshot: imported.snapshot });
      }

      if (pathname === "/api/reforma/simulate" && method === "POST") {
        const body = await readJsonBody(req);
        const sim = simulateReformaTax(body);
        await appendAuditLog({
          category: "simulador",
          action: "simular_reforma",
          message: sim.bloqueado
            ? `Simulação bloqueada por pendências (${sim.pendencias.length}) para data ${sim.referenceDate}.`
            : `Simulação executada (${sim.referenceDate} · CST ${sim.cstIbsCbs}/${sim.cClassTrib} · Total IBS/CBS R$ ${sim.resultado.totalTributosIbsCbs}).`,
        }, dataDir);
        return sendJson(res, 200, sim);
      }

      if (pathname === "/api/reforma/audit" && method === "POST") {
        const body = await readJsonBody(req);
        let rtcCatalog = null;
        let ncmCatalog = null;
        try { rtcCatalog = (await loadLocalRtcCatalog(dataDir)).catalog; } catch { /* optional */ }
        try { ncmCatalog = (await loadLocalNcm(dataDir)).catalog; } catch { /* optional */ }
        const cestLocalCatalog = await loadLocalCestCatalog(dataDir);
        const report = evaluateReformaAudit({
          product: body.product || {},
          rtcCatalog,
          ncmCatalog,
          cestLocalCatalog,
          companyRegime: body.companyRegime || "lucro_real",
          documentType: body.documentType || "NFE",
          referenceDate: body.referenceDate || new Date().toISOString().slice(0, 10),
        });
        return sendJson(res, 200, report);
      }

      if (pathname === "/api/ansg/catalog" && method === "GET") {
        const params = await resolveSavedAnsgParams(dataDir);
        const catalog = await inspectAnsgFiscalCatalog(params);
        await appendAuditLog({
          category: "ansg",
          action: "inspecionar_catalogo",
          message: `Catálogo PostgreSQL ANSG inspecionado em leitura (${catalog.totalColumnsMapped} colunas fiscais, ${catalog.totalTriggersFound} triggers).`,
        }, dataDir);
        return sendJson(res, 200, catalog);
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
