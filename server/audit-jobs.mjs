import { COMPANY_REGIMES, evaluateReformaAudit } from "./reforma-tributaria.mjs";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { inspectFiscalCodes } from "../src/services/fiscal-reference.ts";
import { normalizeNcm } from "../src/services/fiscal-local-core.js";
import { matchCestForNcm, normalizeCest } from "./cest.mjs";
import { appendAuditLog, getDataDir } from "./store.mjs";

const activeJobs = new Map();

const STATUS_LABELS = {
  referencia_oficial_localizada: "Conforme",
  divergencia_identificada: "Divergência",
  multiplos_enquadramentos: "Múltiplos CESTs",
  revisao_especializada: "Revisão recomendada",
};

const ORIGEM_IBSCBS_LABELS = {
  config_trib_prod: "Config. Trib. (Produto)",
  config_trib_ncm: "Config. Trib. (NCM)",
  grade_trib: "Grade Tributária",
  ausente: "Sem regra",
};

export function evaluateAuditRow(item, ncmByCode, cestLocalCatalog = null, fiscalOptions = null) {
  const ncmRaw = String(item.ncm || "").trim();
  const ncmNorm = normalizeNcm(ncmRaw);
  const officialNcm = ncmNorm && ncmByCode ? ncmByCode.get(ncmNorm) ?? null : null;
  const ean = String(item.ean || "").trim();
  const cestRaw = String(item.cest || "").trim();
  const cestNorm = normalizeCest(cestRaw);
  const cstIbsCbs = String(item.cstIbsCbs || "").trim();
  const cClassTrib = String(item.cClassTrib || "").trim();
  const origemIbsCbs = String(item.origemIbsCbs || (cstIbsCbs || cClassTrib ? "grade_trib" : "ausente"));
  const codes = inspectFiscalCodes(ean, cstIbsCbs, cClassTrib);
  const cestMatch = matchCestForNcm(
    ncmNorm || ncmRaw,
    cestLocalCatalog,
    item.cest ? [{ codigo: item.cest, descricao: item.cestDescricao }] : [],
  );

  const flags = [];
  const problemas = [];
  let semNcm = false;
  let ncmFormatoInvalido = false;
  let ncmNaoLocalizado = false;
  let ncmInvalidaErp = false;
  let eanInvalido = false;
  let semEan = false;
  let cestPendente = false;
  let classificacaoInsuficiente = false;
  let semIbsCbs = false;
  let cobertoIbsCbs = false;
  let ibsCbsInvalido = false;

  if (!ncmRaw) {
    semNcm = true;
    classificacaoInsuficiente = true;
    flags.push("sem_ncm");
    problemas.push("NCM ausente no cadastro do produto");
  } else if (!ncmNorm) {
    ncmFormatoInvalido = true;
    flags.push("ncm_formato_invalido");
    problemas.push(`NCM "${ncmRaw}" com formato inválido (esperado 8 dígitos)`);
  } else if (ncmByCode && !officialNcm) {
    ncmNaoLocalizado = true;
    flags.push("ncm_nao_localizado");
    problemas.push(`NCM ${ncmNorm} não consta na tabela oficial vigente`);
  }

  if (item.ncmValidaErp === false) {
    ncmInvalidaErp = true;
    flags.push("ncm_invalida_erp");
    problemas.push("NCM marcada como inválida no cadastro do ERP");
  }

  if (!ean) {
    semEan = true;
    flags.push("sem_ean");
  } else if (codes.barcode === "formato_invalido" || codes.barcode === "digito_invalido") {
    eanInvalido = true;
    flags.push("ean_invalido");
    problemas.push(
      codes.barcode === "digito_invalido"
        ? `EAN/GTIN "${ean}" com dígito verificador inválido`
        : `EAN/GTIN "${ean}" fora do padrão GTIN-8/12/13/14`,
    );
  }

  if (cestRaw && !cestNorm) {
    cestPendente = true;
    flags.push("cest_pendente");
    problemas.push(`CEST "${cestRaw}" fora do padrão de 7 dígitos`);
  } else if (cestMatch.multipleMatches) {
    cestPendente = true;
    flags.push("cest_pendente");
    problemas.push(`Múltiplos CESTs possíveis para o NCM (${cestMatch.candidates.length} opções)`);
  } else if (!cestRaw && cestMatch.candidates.length > 0) {
    cestPendente = true;
    flags.push("cest_pendente");
    problemas.push(`Possível CEST (${cestMatch.candidates[0].formatted}) ausente no cadastro`);
  }

  if (!cstIbsCbs && !cClassTrib) {
    semIbsCbs = true;
    flags.push("sem_ibscbs");
  } else if (codes.rtc === "incompleto_ou_invalido" || codes.rtc === "prefixo_incompativel") {
    ibsCbsInvalido = true;
    flags.push("ibscbs_revisar");
    problemas.push(`CST IBS/CBS (${cstIbsCbs || "—"}) e cClassTrib (${cClassTrib || "—"}) incompletos ou incompatíveis`);
  } else {
    cobertoIbsCbs = true;
  }

  if (!ean && !ncmRaw) {
    classificacaoInsuficiente = true;
  }

  const reforma = fiscalOptions
    ? evaluateReformaAudit({
        product: { ...item, cstIbsCbs, cClassTrib },
        ncmCatalog: ncmByCode ? { entries: officialNcm ? [officialNcm] : [] } : null,
        cestLocalCatalog,
        ...fiscalOptions,
      })
    : null;

  let isCandidato = false;
  if (reforma) {
    if (reforma.regime.id === "nao_confirmado") {
      flags.push("regime_nao_confirmado");
      problemas.push("Regime tributário da empresa não confirmado em Configurações");
    }
    if (reforma.impostoSeletivo.status === "candidato_anexo_xvii") {
      isCandidato = true;
      flags.push("is_revisar");
      problemas.push("NCM candidato ao Imposto Seletivo (verificar exceções 2027+)");
    }
    if (reforma.rtcValidation?.status === "divergente") {
      ibsCbsInvalido = true;
      if (!flags.includes("ibscbs_revisar")) flags.push("ibscbs_revisar");
      for (const msg of reforma.rtcValidation.issues || []) {
        if (!problemas.includes(msg)) problemas.push(msg);
      }
    } else if (semIbsCbs && reforma.regime.recolheIbsCbsForaDas === true) {
      if (!flags.includes("ibscbs_revisar")) flags.push("ibscbs_revisar");
      problemas.push(`Sem regra IBS/CBS configurada (obrigatório para ${reforma.regime.nome})`);
    } else if (semIbsCbs) {
      problemas.push("Sem regra IBS/CBS configurada no Nereus");
    }
  } else if (semIbsCbs) {
    // Sem contexto fiscal completo, apenas marca flag sem_ibscbs sem poluir problemas obrigatórios
  }

  const temDivergencia =
    reforma?.classificacao === "divergencia_identificada" ||
    semNcm ||
    ncmFormatoInvalido ||
    ncmNaoLocalizado ||
    ncmInvalidaErp ||
    eanInvalido ||
    ibsCbsInvalido ||
    Boolean(cestRaw && !cestNorm);

  let status;
  if (temDivergencia) {
    status = "divergencia_identificada";
  } else if (cestMatch.multipleMatches) {
    status = "multiplos_enquadramentos";
  } else if (
    reforma &&
    (flags.includes("regime_nao_confirmado") ||
      flags.includes("is_revisar") ||
      flags.includes("ibscbs_revisar") ||
      (semIbsCbs && reforma.regime.recolheIbsCbsForaDas === true))
  ) {
    status = "revisao_especializada";
  } else if (officialNcm) {
    status = "referencia_oficial_localizada";
  } else {
    status = "revisao_especializada";
  }

  const conforme = status === "referencia_oficial_localizada";
  const revisaoEspecializada = status === "revisao_especializada" || status === "multiplos_enquadramentos";

  return {
    id: String(item.id),
    descricao: String(item.descricao || "").trim(),
    ean,
    ncm: ncmRaw,
    ncmOficialDesc: officialNcm?.description || "",
    cest: cestRaw,
    cstIbsCbs,
    cClassTrib,
    origemIbsCbs,
    status,
    flags,
    problemas,
    metrics: {
      semNcm,
      ncmFormatoInvalido,
      ncmNaoLocalizado,
      ncmInvalidaErp,
      eanInvalido,
      semEan,
      cestPendente,
      classificacaoInsuficiente,
      cobertoIbsCbs,
      semIbsCbs,
      isCandidato,
      conforme,
      revisaoEspecializada,
      temDivergencia,
      aguardandoRevisao: temDivergencia || revisaoEspecializada,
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
  fetchPage = null,
  scanBatches = null,
  ncmCatalog,
  ncmSnapshot,
  cestLocalCatalog = null,
  companyRegime = null,
  companyRegimeLabel = null,
  referenceDate,
  rtcCatalog = null,
  chunkSize = 200,
  dataDir = getDataDir(),
}) {
  const id = randomUUID();
  const startedMs = Date.now();
  const regimeInfo = companyRegime ? COMPANY_REGIMES[companyRegime] ?? null : null;
  const job = {
    id,
    companyId: String(companyId),
    status: "running",
    cancelled: false,
    startedAt: new Date(startedMs).toISOString(),
    finishedAt: null,
    elapsedMs: 0,
    error: null,
    context: {
      regimeId: companyRegime || null,
      regimeLabel: companyRegimeLabel || regimeInfo?.nome || null,
      referenceDate: referenceDate || new Date().toISOString().slice(0, 10),
    },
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
      conformes: 0,
      revisaoEspecializada: 0,
      semNcm: 0,
      ncmFormatoInvalido: 0,
      ncmNaoLocalizado: 0,
      ncmInvalidaErp: 0,
      eanInvalido: 0,
      semEan: 0,
      cestPendente: 0,
      cobertosIbsCbs: 0,
      semIbsCbs: 0,
      isCandidatos: 0,
      classificacaoInsuficiente: 0,
      divergenciasIdentificadas: 0,
      aguardandoRevisao: 0,
    },
    rows: [],
  };

  activeJobs.set(id, job);
  const ncmByCode = ncmCatalog ? new Map(ncmCatalog.entries.map((e) => [e.code, e])) : null;
  const fiscalOptions = companyRegime ? { companyRegime, referenceDate, rtcCatalog } : null;

  const processBatchItems = (items) => {
    for (const item of items) {
      if (job.cancelled) break;
      const evaluated = evaluateAuditRow(item, ncmByCode, cestLocalCatalog, fiscalOptions);
      job.rows.push({
        id: evaluated.id,
        descricao: evaluated.descricao,
        ean: evaluated.ean,
        ncm: evaluated.ncm,
        ncmOficialDesc: evaluated.ncmOficialDesc,
        cest: evaluated.cest,
        cstIbsCbs: evaluated.cstIbsCbs,
        cClassTrib: evaluated.cClassTrib,
        origemIbsCbs: evaluated.origemIbsCbs,
        status: evaluated.status,
        flags: evaluated.flags,
        problemas: evaluated.problemas,
      });
      job.metrics.produtosAnalisados += 1;
      if (evaluated.metrics.conforme) job.metrics.conformes += 1;
      if (evaluated.metrics.revisaoEspecializada) job.metrics.revisaoEspecializada += 1;
      if (evaluated.metrics.semNcm) job.metrics.semNcm += 1;
      if (evaluated.metrics.ncmFormatoInvalido) job.metrics.ncmFormatoInvalido += 1;
      if (evaluated.metrics.ncmNaoLocalizado) job.metrics.ncmNaoLocalizado += 1;
      if (evaluated.metrics.ncmInvalidaErp) job.metrics.ncmInvalidaErp += 1;
      if (evaluated.metrics.eanInvalido) job.metrics.eanInvalido += 1;
      if (evaluated.metrics.semEan) job.metrics.semEan += 1;
      if (evaluated.metrics.cestPendente) job.metrics.cestPendente += 1;
      if (evaluated.metrics.cobertoIbsCbs) job.metrics.cobertosIbsCbs += 1;
      if (evaluated.metrics.semIbsCbs) job.metrics.semIbsCbs += 1;
      if (evaluated.metrics.isCandidato) job.metrics.isCandidatos += 1;
      if (evaluated.metrics.classificacaoInsuficiente) job.metrics.classificacaoInsuficiente += 1;
      if (evaluated.metrics.temDivergencia) job.metrics.divergenciasIdentificadas += 1;
      if (evaluated.metrics.aguardandoRevisao) job.metrics.aguardandoRevisao += 1;
    }
    job.elapsedMs = Date.now() - startedMs;
  };

  void (async () => {
    try {
      if (typeof scanBatches === "function") {
        await scanBatches({
          shouldCancel: () => job.cancelled,
          onBatch: async ({ total, items }) => {
            if (job.cancelled) return;
            job.metrics.totalProdutos = Number(total || 0);
            if (Array.isArray(items) && items.length > 0) {
              processBatchItems(items);
            }
            // Libera o event loop entre lotes para manter polling de progresso responsivo
            await new Promise((resolve) => setImmediate(resolve));
          },
        });
      } else if (typeof fetchPage === "function") {
        let page = 1;
        let requestSize = Math.max(1, Number(chunkSize) || 200);
        let prevSignature = "";

        for (;;) {
          if (job.cancelled) break;
          const batch = await fetchPage(page, requestSize);
          const total = Number(batch?.total || 0);
          if (total > 0) job.metrics.totalProdutos = total;
          const items = Array.isArray(batch?.items) ? batch.items : [];
          if (items.length === 0) break;

          // Proteção contra loop infinito caso o provedor ignore o número da página
          const signature = `${items.length}:${items[0]?.id ?? ""}:${items[items.length - 1]?.id ?? ""}`;
          if (signature === prevSignature) break;
          prevSignature = signature;

          // Se o provedor limitar pageSize (ex.: 100), adapta para as próximas páginas sem truncar o total
          if (Number(batch?.pageSize) > 0 && Number(batch.pageSize) < requestSize) {
            requestSize = Number(batch.pageSize);
          }

          processBatchItems(items);

          if (job.metrics.totalProdutos > 0 && job.metrics.produtosAnalisados >= job.metrics.totalProdutos) {
            break;
          }
          // Só encerra por lote parcial se totalProdutos não foi informado
          if (job.metrics.totalProdutos === 0 && items.length < requestSize) {
            break;
          }
          page += 1;
          await new Promise((resolve) => setImmediate(resolve));
        }
      } else {
        throw new Error("Fonte de dados de produtos não configurada para a auditoria em massa.");
      }

      job.elapsedMs = Date.now() - startedMs;
      if (job.cancelled) {
        job.status = "cancelled";
        job.finishedAt = new Date().toISOString();
      } else {
        // Garante consistência quando totalProdutos veio 0 mas linhas foram analisadas
        if (job.metrics.totalProdutos < job.metrics.produtosAnalisados) {
          job.metrics.totalProdutos = job.metrics.produtosAnalisados;
        }
        const finishedAt = new Date().toISOString();
        await persistCompanyAudit(
          job.companyId,
          {
            id: job.id,
            companyId: job.companyId,
            status: "completed",
            startedAt: job.startedAt,
            finishedAt,
            elapsedMs: job.elapsedMs,
            context: job.context,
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
            message: `Auditoria completa concluída (Empresa ${job.companyId}): ${job.metrics.produtosAnalisados} produtos analisados em ${(job.elapsedMs / 1000).toFixed(1)}s, ${job.metrics.conformes} conformes, ${job.metrics.divergenciasIdentificadas} divergências.`,
          },
          dataDir,
        );
        job.finishedAt = finishedAt;
        job.status = "completed";
      }
    } catch (error) {
      job.status = "failed";
      job.error = error instanceof Error ? error.message : "Erro durante auditoria em massa.";
      job.elapsedMs = Date.now() - startedMs;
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

function filterAuditRows(rows, { filter = "todos", q = "" } = {}) {
  const term = String(q || "").trim().toLowerCase();
  return (rows || []).filter((row) => {
    const flags = Array.isArray(row.flags) ? row.flags : [];
    if (filter !== "todos") {
      if (filter === "divergencias") {
        if (row.status !== "divergencia_identificada") return false;
      } else if (filter === "conformes") {
        if (row.status !== "referencia_oficial_localizada") return false;
      } else if (filter === "revisao") {
        if (row.status !== "revisao_especializada" && row.status !== "multiplos_enquadramentos") return false;
      } else if (!flags.includes(filter)) {
        return false;
      }
    }
    if (term) {
      const problemasText = Array.isArray(row.problemas) ? row.problemas.join(" ").toLowerCase() : "";
      return (
        String(row.id || "").toLowerCase().includes(term) ||
        String(row.descricao || "").toLowerCase().includes(term) ||
        String(row.ncm || "").toLowerCase().includes(term) ||
        String(row.ean || "").toLowerCase().includes(term) ||
        String(row.cstIbsCbs || "").toLowerCase().includes(term) ||
        String(row.cClassTrib || "").toLowerCase().includes(term) ||
        problemasText.includes(term)
      );
    }
    return true;
  });
}

export function getMassAuditJobView(jobOrSaved, { filter = "todos", q = "", page = 1, pageSize = 25 } = {}) {
  if (!jobOrSaved) return null;
  const filtered = filterAuditRows(jobOrSaved.rows, { filter, q });

  const p = Math.max(1, Number(page) || 1);
  const ps = Math.min(Math.max(Number(pageSize) || 25, 1), 100);
  const start = (p - 1) * ps;
  const total = jobOrSaved.metrics?.totalProdutos || 0;
  const analyzed = jobOrSaved.metrics?.produtosAnalisados || 0;
  const progress =
    total > 0 ? Math.min(100, Math.round((analyzed / total) * 100)) : jobOrSaved.status === "completed" ? 100 : 0;

  return {
    id: jobOrSaved.id,
    companyId: jobOrSaved.companyId,
    status: jobOrSaved.status,
    startedAt: jobOrSaved.startedAt,
    finishedAt: jobOrSaved.finishedAt,
    elapsedMs:
      typeof jobOrSaved.elapsedMs === "number"
        ? jobOrSaved.elapsedMs
        : jobOrSaved.startedAt && jobOrSaved.finishedAt
          ? Math.max(0, new Date(jobOrSaved.finishedAt).getTime() - new Date(jobOrSaved.startedAt).getTime())
          : 0,
    error: jobOrSaved.error || null,
    progress,
    context: jobOrSaved.context || null,
    reference: jobOrSaved.reference,
    metrics: jobOrSaved.metrics,
    filteredTotal: filtered.length,
    page: p,
    pageSize: ps,
    items: filtered.slice(start, start + ps),
  };
}

function csvCell(value) {
  const str = String(value ?? "").replace(/\r?\n/g, " ");
  if (str.includes(";") || str.includes('"') || str.includes(",")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportMassAuditCsv(jobOrSaved, { filter = "todos", q = "" } = {}) {
  if (!jobOrSaved) return null;
  const filtered = filterAuditRows(jobOrSaved.rows, { filter, q });
  const header = [
    "Codigo",
    "Descricao",
    "EAN",
    "NCM",
    "Descricao_NCM_Oficial",
    "CEST",
    "CST_IBSCBS",
    "cClassTrib",
    "Origem_IBSCBS",
    "Situacao",
    "Problemas",
  ].join(";");
  const lines = [header];
  for (const row of filtered) {
    lines.push(
      [
        row.id,
        row.descricao,
        row.ean,
        row.ncm,
        row.ncmOficialDesc,
        row.cest,
        row.cstIbsCbs || "",
        row.cClassTrib || "",
        ORIGEM_IBSCBS_LABELS[row.origemIbsCbs] || row.origemIbsCbs || "",
        STATUS_LABELS[row.status] || row.status,
        Array.isArray(row.problemas) ? row.problemas.join(" | ") : "",
      ]
        .map(csvCell)
        .join(";"),
    );
  }
  return `\uFEFF${lines.join("\r\n")}`;
}

export function exportMassAuditJson(jobOrSaved, { filter = "todos", q = "" } = {}) {
  if (!jobOrSaved) return null;
  const filtered = filterAuditRows(jobOrSaved.rows, { filter, q });
  return {
    id: jobOrSaved.id,
    companyId: jobOrSaved.companyId,
    status: jobOrSaved.status,
    startedAt: jobOrSaved.startedAt,
    finishedAt: jobOrSaved.finishedAt,
    elapsedMs: jobOrSaved.elapsedMs || 0,
    context: jobOrSaved.context || null,
    reference: jobOrSaved.reference || null,
    metrics: jobOrSaved.metrics,
    filter,
    q,
    totalExported: filtered.length,
    items: filtered,
  };
}

export function getActiveMassAuditJob(jobId, companyId) {
  const job = activeJobs.get(jobId);
  if (!job) return null;
  // Strict company isolation
  if (companyId && String(job.companyId) !== String(companyId)) return null;
  return job;
}
