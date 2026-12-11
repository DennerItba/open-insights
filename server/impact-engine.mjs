import { randomUUID } from "node:crypto";
import { normalizeNcm } from "../src/services/fiscal-local-core.js";
import { createNotification } from "./notifications.mjs";
import { appendAuditLog, getDataDir } from "./store.mjs";

export const IMPACT_STATUSES = {
  sem_impacto_demonstrado: "Sem impacto demonstrado",
  impacto_potencial: "Impacto potencial",
  alteracao_necessaria_regra_aprovada: "Alteração necessária conforme regra aprovada",
  alteracao_vigencia_futura: "Alteração com vigência futura",
  cadastro_insuficiente: "Cadastro insuficiente",
  revisao_especializada: "Revisão especializada necessária",
  conflito_regras: "Conflito de regras",
  fonte_indisponivel: "Fonte indisponível",
};

const impactJobs = new Map();

export function classifyProductImpact(product, { affectedNcms = new Set(), futureNcms = new Set(), approvedNcms = new Set(), conflictingNcms = new Set(), sourceAvailable = true } = {}) {
  const ncmRaw = String(product.ncm || "").trim();
  const ncmNorm = normalizeNcm(ncmRaw);

  if (!sourceAvailable) {
    return { status: "fonte_indisponivel", label: IMPACT_STATUSES.fonte_indisponivel, reason: "Fonte oficial indisponível para cruzamento." };
  }
  if (!ncmRaw || !ncmNorm) {
    return { status: "cadastro_insuficiente", label: IMPACT_STATUSES.cadastro_insuficiente, reason: "NCM ausente ou com formato inválido impede análise conclusiva." };
  }
  if (conflictingNcms.has(ncmNorm)) {
    return { status: "conflito_regras", label: IMPACT_STATUSES.conflito_regras, reason: "Conflito entre regras normativas para este NCM." };
  }
  if (approvedNcms.has(ncmNorm)) {
    return { status: "alteracao_necessaria_regra_aprovada", label: IMPACT_STATUSES.alteracao_necessaria_regra_aprovada, reason: "Regra aprovada indica revisão necessária (escrita automática no ANSG bloqueada)." };
  }
  if (futureNcms.has(ncmNorm)) {
    return { status: "alteracao_vigencia_futura", label: IMPACT_STATUSES.alteracao_vigencia_futura, reason: "Alteração normativa publicada com vigência futura; não antecipar no ERP atual." };
  }
  if (affectedNcms.has(ncmNorm)) {
    return { status: "impacto_potencial", label: IMPACT_STATUSES.impacto_potencial, reason: "NCM consta na lista de alterações detectadas; encaminhar para revisão fiscal." };
  }
  return { status: "sem_impacto_demonstrado", label: IMPACT_STATUSES.sem_impacto_demonstrado, reason: "Nenhuma alteração detectada para o NCM no recorte analisado." };
}

export function startImpactAnalysisJob({
  companyId,
  fetchPage,
  affectedNcms = [],
  futureNcms = [],
  approvedNcms = [],
  conflictingNcms = [],
  sourceAvailable = true,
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
    totalProdutos: 0,
    analisados: 0,
    counts: {
      sem_impacto_demonstrado: 0,
      impacto_potencial: 0,
      alteracao_necessaria_regra_aprovada: 0,
      alteracao_vigencia_futura: 0,
      cadastro_insuficiente: 0,
      revisao_especializada: 0,
      conflito_regras: 0,
      fonte_indisponivel: 0,
    },
    rows: [],
  };

  impactJobs.set(id, job);
  const sets = {
    affectedNcms: new Set(affectedNcms.map((c) => String(c).replace(/\D/g, ""))),
    futureNcms: new Set(futureNcms.map((c) => String(c).replace(/\D/g, ""))),
    approvedNcms: new Set(approvedNcms.map((c) => String(c).replace(/\D/g, ""))),
    conflictingNcms: new Set(conflictingNcms.map((c) => String(c).replace(/\D/g, ""))),
    sourceAvailable,
  };

  void (async () => {
    try {
      let page = 1;
      for (;;) {
        if (job.cancelled) {
          job.status = "cancelled";
          break;
        }
        const batch = await fetchPage(page, chunkSize);
        job.totalProdutos = Number(batch.total || 0);
        const items = Array.isArray(batch.items) ? batch.items : [];
        if (!items.length) break;

        for (const item of items) {
          if (job.cancelled) break;
          const evalRes = classifyProductImpact(item, sets);
          job.counts[evalRes.status] = (job.counts[evalRes.status] || 0) + 1;
          job.analisados += 1;
          if (evalRes.status !== "sem_impacto_demonstrado") {
            job.rows.push({
              id: String(item.id),
              descricao: String(item.descricao || "").trim(),
              ncm: String(item.ncm || "").trim(),
              ean: String(item.ean || "").trim(),
              status: evalRes.status,
              label: evalRes.label,
              reason: evalRes.reason,
            });
          }
        }

        if (job.analisados >= job.totalProdutos || items.length < chunkSize) break;
        page += 1;
        await new Promise((r) => setImmediate(r));
      }

      if (!job.cancelled) job.status = "completed";
      job.finishedAt = new Date().toISOString();

      const affectedTotal =
        job.counts.impacto_potencial +
        job.counts.alteracao_necessaria_regra_aprovada +
        job.counts.alteracao_vigencia_futura;
      if (affectedTotal > 0) {
        await createNotification({
          type: "produtos_afetados",
          title: `${affectedTotal} produto(s) potencialmente afetado(s)`,
          message: `Análise de impacto na empresa ${job.companyId} identificou ${affectedTotal} produto(s) para revisão fiscal.`,
          priority: "alta",
          tributo: "NCM/IBS/CBS",
          companyId: job.companyId,
          dedupeKey: `impact:${job.companyId}:${job.id}`,
        }, dataDir);
      }

      await appendAuditLog({
        category: "impacto",
        action: "analisar_impacto",
        message: `Motor de Impacto analisou ${job.analisados} produtos da empresa ${job.companyId} (${affectedTotal} afetados).`,
      }, dataDir);
    } catch (error) {
      job.status = "failed";
      job.error = error instanceof Error ? error.message : "Erro na análise de impacto.";
      job.finishedAt = new Date().toISOString();
    }
  })();

  return { id: job.id, status: job.status, companyId: job.companyId };
}

export function getImpactJob(id, companyId, { page = 1, pageSize = 25, statusFilter = "todos" } = {}) {
  const job = impactJobs.get(id);
  if (!job) return null;
  if (companyId && String(job.companyId) !== String(companyId)) return null;
  const filtered = statusFilter === "todos" ? job.rows : job.rows.filter((r) => r.status === statusFilter);
  const p = Math.max(1, Number(page) || 1);
  const ps = Math.min(Math.max(Number(pageSize) || 25, 1), 100);
  const start = (p - 1) * ps;
  const progress = job.totalProdutos > 0 ? Math.min(100, Math.round((job.analisados / job.totalProdutos) * 100)) : job.status === "completed" ? 100 : 0;
  return {
    id: job.id,
    companyId: job.companyId,
    status: job.status,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    error: job.error,
    progress,
    totalProdutos: job.totalProdutos,
    analisados: job.analisados,
    counts: job.counts,
    filteredTotal: filtered.length,
    page: p,
    pageSize: ps,
    items: filtered.slice(start, start + ps),
  };
}

export function cancelImpactJob(id) {
  const job = impactJobs.get(id);
  if (!job) return null;
  job.cancelled = true;
  if (job.status === "running") job.status = "cancelled";
  job.finishedAt = new Date().toISOString();
  return { id: job.id, status: job.status };
}
