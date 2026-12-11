import { evaluateReformaAudit } from "./reforma-tributaria.mjs";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { inspectFiscalCodes } from "../src/services/fiscal-reference.ts";
import { normalizeNcm } from "../src/services/fiscal-local-core.js";
import { matchCestForNcm, normalizeCest } from "./cest.mjs";
import { appendAuditLog, getDataDir } from "./store.mjs";

const activeJobs = new Map();

export function evaluateAuditRow(item, ncmByCode, cestLocalCatalog = null, fiscalOptions = null) {
  const ncmRaw = String(item.ncm || "").trim();
  const ncmNorm = normalizeNcm(ncmRaw);
  const officialNcm = ncmNorm && ncmByCode ? ncmByCode.get(ncmNorm) ?? null : null;
  const ean = String(item.ean || "").trim();
  const cestRaw = String(item.cest || "").trim();
  const cestNorm = normalizeCest(cestRaw);
  const cstIbsCbs = String(item.cstIbsCbs || "").trim();
  const cClassTrib = String(item.cClassTrib || "").trim();
  const codes = inspectFiscalCodes(ean, cstIbsCbs, cClassTrib);
  const cestMatch = matchCestForNcm(ncmNorm || ncmRaw, cestLocalCatalog, item.cest ? [{ codigo: item.cest, descricao: item.cestDescricao }] : []);

  const flags = [];
  let semNcm = false;
  let ncmFormatoInvalido = false;
  let ncmNaoLocalizado = false;
  let eanInvalido = false;
  let cestPendente = false;
  let classificacaoInsuficiente = false;

  if (!ncmRaw) {
    semNcm = true;
    classificacaoInsuficiente = true;
    flags.push("sem_ncm");
  } else if (!ncmNorm) {
    ncmFormatoInvalido = true;
    flags.push("ncm_formato_invalido");
  } else if (ncmByCode && !officialNcm) {
    ncmNaoLocalizado = true;
    flags.push("ncm_nao_localizado");
  }

  if (codes.barcode === "formato_invalido" || codes.barcode === "digito_invalido") {
    eanInvalido = true;
    flags.push("ean_invalido");
  }

  if ((cestRaw && !cestNorm) || cestMatch.multipleMatches || (!cestRaw && cestMatch.candidates.length > 0)) {
    cestPendente = true;
    flags.push("cest_pendente");
  } else if (!cestRaw) {
    cestPendente = true;
  }

  if (!ean && !ncmRaw) {
    classificacaoInsuficiente = true;
  }

  const reforma = fiscalOptions ? evaluateReformaAudit({ product: item, ncmCatalog: ncmByCode ? { entries: officialNcm ? [officialNcm] : [] } : null, cestLocalCatalog, ...fiscalOptions }) : null;
  if (reforma?.regime.id === "nao_confirmado") flags.push("regime_nao_confirmado");
  if (reforma?.impostoSeletivo.status === "candidato_anexo_xvii") flags.push("is_revisar");
  if (reforma?.issues.some(i => i.campo === "IBS/CBS")) flags.push("ibscbs_revisar");
  const temDivergencia = reforma?.classificacao === "divergencia_identificada" || semNcm || ncmFormatoInvalido || ncmNaoLocalizado || eanInvalido || (cestRaw && !cestNorm);
  const status = temDivergencia
    ? "divergencia_identificada"
    : cestMatch.multipleMatches
      ? "multiplos_enquadramentos"
      : officialNcm
        ? "referencia_oficial_localizada"
        : "revisao_especializada";

  return {
    id: String(item.id),
    descricao: String(item.descricao || "").trim(),
    ean,
    ncm: ncmRaw,
    ncmOficialDesc: officialNcm?.description || "",
    cest: cestRaw,
    status: reforma && (flags.includes("regime_nao_confirmado") || flags.includes("is_revisar") || flags.includes("ibscbs_revisar")) && !temDivergencia ? "revisao_especializada" : status,
    reforma,
    flags,
    metrics: {
      semNcm,
      ncmFormatoInvalido,
      ncmNaoLocalizado,
      eanInvalido,
      cestPendente,
      classificacaoInsuficiente,
      temDivergencia,
      aguardandoRevisao: true,
    },
  };
}

async function persistCompanyAudit(companyId, snapshot, dataDir) {
  const dir = join(dataDir, "audits");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const safeCompany = String(companyId).replace(/[^a-zA-Z0-9_-]/g, "_");
  const filePath = join(dir, `company-${safeCompany}.json`);
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(snapshot), { flag: "wx", mode: 0o600, encoding: "utf8" });
    await rename(tmp, filePath);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}

export async function loadPersistedCompanyAudit(companyId, dataDir = getDataDir()) {
  const safeCompany = String(companyId || "").replace(/[^a-zA-Z0-9_-]/g, "_");
  if (!safeCompany) return null;
  const filePath = join(dataDir, "audits", `company-${safeCompany}.json`);
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    if (String(parsed.companyId) !== String(companyId)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function startMassAuditJob({
  companyId,
  fetchPage,
  ncmCatalog,
  ncmSnapshot,
  cestLocalCatalog = null,
  companyRegime = null,
  referenceDate,
  rtcCatalog = null,
  chunkSize = 200,
  dataDir = getDataDir(),
}) {
  const id = randomUUID();
  const job = {
    id,
    companyId: String(companyId),
    status: "running",
    cancelled: false,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
    reference: ncmSnapshot
      ? {
          sha256: ncmSnapshot.sha256,
          checkedAt: ncmSnapshot.checkedAt,
          count: ncmSnapshot.count,
          published: ncmCatalog?.published || "",
          act: ncmCatalog?.act || "",
        }
      : null,
    metrics: {
      totalProdutos: 0,
      produtosAnalisados: 0,
      semNcm: 0,
      ncmFormatoInvalido: 0,
      ncmNaoLocalizado: 0,
      eanInvalido: 0,
      cestPendente: 0,
      classificacaoInsuficiente: 0,
      divergenciasIdentificadas: 0,
      aguardandoRevisao: 0,
    },
    rows: [],
  };

  activeJobs.set(id, job);
  const ncmByCode = ncmCatalog ? new Map(ncmCatalog.entries.map((e) => [e.code, e])) : null;

  void (async () => {
    try {
      let page = 1;
      for (;;) {
        if (job.cancelled) {
          job.status = "cancelled";
          job.finishedAt = new Date().toISOString();
          break;
        }
        const batch = await fetchPage(page, chunkSize);
        job.metrics.totalProdutos = Number(batch.total || 0);
        const items = Array.isArray(batch.items) ? batch.items : [];
        if (items.length === 0) break;

        for (const item of items) {
          if (job.cancelled) break;
          const evaluated = evaluateAuditRow(item, ncmByCode, cestLocalCatalog, companyRegime ? { companyRegime, referenceDate, rtcCatalog } : null);
          job.rows.push({
            id: evaluated.id,
            descricao: evaluated.descricao,
            ean: evaluated.ean,
            ncm: evaluated.ncm,
            ncmOficialDesc: evaluated.ncmOficialDesc,
            cest: evaluated.cest,
            status: evaluated.status,
            flags: evaluated.flags,
            reforma: evaluated.reforma,
          });
          job.metrics.produtosAnalisados += 1;
          if (evaluated.metrics.semNcm) job.metrics.semNcm += 1;
          if (evaluated.metrics.ncmFormatoInvalido) job.metrics.ncmFormatoInvalido += 1;
          if (evaluated.metrics.ncmNaoLocalizado) job.metrics.ncmNaoLocalizado += 1;
          if (evaluated.metrics.eanInvalido) job.metrics.eanInvalido += 1;
          if (evaluated.metrics.cestPendente) job.metrics.cestPendente += 1;
          if (evaluated.metrics.classificacaoInsuficiente) job.metrics.classificacaoInsuficiente += 1;
          if (evaluated.metrics.temDivergencia) job.metrics.divergenciasIdentificadas += 1;
          if (evaluated.metrics.aguardandoRevisao) job.metrics.aguardandoRevisao += 1;
        }

        if (job.metrics.produtosAnalisados >= job.metrics.totalProdutos || items.length < chunkSize) {
          break;
        }
        page += 1;
        // Yield event loop so HTTP server remains responsive
        await new Promise((resolve) => setImmediate(resolve));
      }

      if (!job.cancelled) {
        job.status = "completed";
        job.finishedAt = new Date().toISOString();
        await persistCompanyAudit(
          job.companyId,
          {
            id: job.id,
            companyId: job.companyId,
            status: job.status,
            startedAt: job.startedAt,
            finishedAt: job.finishedAt,
            reference: job.reference,
            metrics: job.metrics,
            rows: job.rows,
          },
          dataDir,
        );
        await appendAuditLog(
          {
            category: "auditoria",
            action: "auditoria_massa_concluida",
            message: `Auditoria em massa concluída (Empresa ${job.companyId}): ${job.metrics.produtosAnalisados} analisados, ${job.metrics.divergenciasIdentificadas} com divergências.`,
          },
          dataDir,
        );
      }
    } catch (error) {
      job.status = "failed";
      job.error = error instanceof Error ? error.message : "Erro durante auditoria em massa.";
      job.finishedAt = new Date().toISOString();
    }
  })();

  return { id: job.id, status: job.status, companyId: job.companyId };
}

export function cancelMassAuditJob(jobId) {
  const job = activeJobs.get(jobId);
  if (!job) return null;
  job.cancelled = true;
  if (job.status === "running") job.status = "cancelled";
  job.finishedAt = new Date().toISOString();
  return { id: job.id, status: job.status };
}

export function getMassAuditJobView(jobOrSaved, { filter = "todos", q = "", page = 1, pageSize = 25 } = {}) {
  if (!jobOrSaved) return null;
  const term = String(q || "").trim().toLowerCase();
  const filtered = (jobOrSaved.rows || []).filter((row) => {
    if (filter !== "todos") {
      if (filter === "divergencias" && row.status !== "divergencia_identificada") return false;
      else if (filter !== "divergencias" && !row.flags.includes(filter)) return false;
    }
    if (term) {
      return (
        row.id.toLowerCase().includes(term) ||
        row.descricao.toLowerCase().includes(term) ||
        row.ncm.toLowerCase().includes(term) ||
        row.ean.toLowerCase().includes(term)
      );
    }
    return true;
  });

  const p = Math.max(1, Number(page) || 1);
  const ps = Math.min(Math.max(Number(pageSize) || 25, 1), 100);
  const start = (p - 1) * ps;
  const total = jobOrSaved.metrics.totalProdutos || 0;
  const analyzed = jobOrSaved.metrics.produtosAnalisados || 0;
  const progress = total > 0 ? Math.min(100, Math.round((analyzed / total) * 100)) : jobOrSaved.status === "completed" ? 100 : 0;

  return {
    id: jobOrSaved.id,
    companyId: jobOrSaved.companyId,
    status: jobOrSaved.status,
    startedAt: jobOrSaved.startedAt,
    finishedAt: jobOrSaved.finishedAt,
    error: jobOrSaved.error || null,
    progress,
    reference: jobOrSaved.reference,
    metrics: jobOrSaved.metrics,
    filteredTotal: filtered.length,
    page: p,
    pageSize: ps,
    items: filtered.slice(start, start + ps),
  };
}

export function getActiveMassAuditJob(jobId, companyId) {
  const job = activeJobs.get(jobId);
  if (!job) return null;
  // Strict company isolation
  if (companyId && String(job.companyId) !== String(companyId)) return null;
  return job;
}
