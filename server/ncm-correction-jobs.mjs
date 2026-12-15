import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import postgres from "postgres";

import { loadSavedCompanyProfile } from "./company-profile.mjs";
import { applyApprovedProposal } from "./erp-writer.mjs";
import { normalizePositiveBigIntId } from "./ids.mjs";
import { getNcmStatus, loadLocalNcm, syncOfficialNcm } from "./ncm.mjs";
import {
  assessProductNcm,
  loadApprovedNcmRules,
  NCM_DEFECT_CODES,
  NCM_TREATMENT_LEVELS,
  readEntryXmlNcmEvidence,
  saveApprovedNcmRule,
  validateNcmPreflight,
} from "./ncm-preflight.mjs";
import { resolveCompanyRegimePolicy } from "./nereus-config-trib.mjs";
import { approveProposal, createProposal } from "./proposals.mjs";
import { loadLocalRtcCatalog } from "./rtc-catalog.mjs";
import { appendAuditLog, getDataDir } from "./store.mjs";
import { loadUpdateConfig } from "./update-engine.mjs";

const activeAnalysisJobs = new Map();
const activeApplyJobs = new Map();

function connectReadOnly(connParams) {
  return postgres({
    host: connParams.host,
    port: Number(connParams.port) || 5432,
    database: connParams.database,
    username: connParams.user,
    password: connParams.password,
    ssl: connParams.sslMode === "require" ? { rejectUnauthorized: true } : connParams.sslMode === "prefer" ? "prefer" : false,
    max: 1,
    prepare: false,
    connect_timeout: 8,
    idle_timeout: 10,
    connection: {
      statement_timeout: 25_000,
      lock_timeout: 3000,
      application_name: "WDTECH_NCM_PREFLIGHT_RO",
    },
  });
}

async function atomicWriteJson(filePath, value) {
  const dir = join(filePath, "..");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(value, null, 2), { flag: "wx", mode: 0o600, encoding: "utf8" });
    await rename(tmp, filePath);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}

function getLatestAnalysisPath(companyId, dataDir) {
  const safe = String(companyId || "default").replace(/[^a-zA-Z0-9_-]/g, "_");
  return join(dataDir, "ncm-correction", `company-${safe}-latest.json`);
}

export async function loadLatestNcmAnalysis(companyId, dataDir = getDataDir()) {
  try {
    const raw = await readFile(getLatestAnalysisPath(companyId, dataDir), "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || String(parsed.companyId) !== String(companyId)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function computeNcmCorrectionSummary(items = [], totalProdutos = items.length, correcoesRealizadas = 0) {
  let ncmsValidos = 0;
  let ncmsIncorretos = 0;
  let ncmsAusentes = 0;
  let correcoesIdentificadas = 0;
  let pendenciasRevisao = 0;
  let produtosBloqueados = 0;
  let produtosLiberadosIbsCbs = 0;
  let corrigidosNaLista = 0;

  for (const it of items) {
    if (it.corrigidoEm) corrigidosNaLista += 1;
    if (it.situacao === NCM_TREATMENT_LEVELS.VALIDADO) {
      ncmsValidos += 1;
      if (it.liberadoParaIbsCbs) produtosLiberadosIbsCbs += 1;
    } else {
      const defects = Array.isArray(it.defects) ? it.defects : [];
      if (defects.includes(NCM_DEFECT_CODES.VAZIO) || !it.ncmAtual) {
        ncmsAusentes += 1;
      } else {
        ncmsIncorretos += 1;
      }
      if (it.ncmSugerido) correcoesIdentificadas += 1;
      if (it.situacao === NCM_TREATMENT_LEVELS.REVISAO_NECESSARIA) pendenciasRevisao += 1;
      if (it.situacao === NCM_TREATMENT_LEVELS.BLOQUEADO) produtosBloqueados += 1;
    }
  }

  return {
    totalProdutos: Math.max(totalProdutos, items.length),
    produtosAnalisados: items.length,
    ncmsValidos,
    ncmsIncorretos,
    ncmsAusentes,
    correcoesIdentificadas,
    correcoesRealizadas: Math.max(correcoesRealizadas, corrigidosNaLista),
    pendenciasRevisao,
    produtosBloqueados,
    produtosLiberadosIbsCbs,
  };
}

export async function syncLatestNcmAnalysisAfterApply({
  companyId,
  applyResults = [],
  dataDir = getDataDir(),
}) {
  const succeededList = (Array.isArray(applyResults) ? applyResults : []).filter(
    (r) => r && r.ok === true && r.dryRun !== true && r.productId && r.afterNcm,
  );
  if (succeededList.length === 0) return null;

  const existing = await loadLatestNcmAnalysis(companyId, dataDir);
  if (!existing || !Array.isArray(existing.items)) return null;

  const byProductId = new Map(succeededList.map((r) => [String(r.productId), r]));
  const nowIso = new Date().toISOString();
  let updatedCount = 0;

  const nextItems = existing.items.map((item) => {
    const applied = byProductId.get(String(item.productId));
    if (!applied) return item;
    updatedCount += 1;
    const beforeNcm = String(applied.beforeNcm ?? item.ncmAtual ?? "").trim();
    const afterNcm = String(applied.afterNcm || "").trim();
    const officialDesc = String(applied.officialDescription || item.descricaoOficialSugerido || item.descricaoOficialAtual || "").trim();
    const ibsApplied = applied.ibsCbsExecution?.status === "aplicado";

    return {
      ...item,
      ncmAnterior: beforeNcm,
      ncmAtual: afterNcm,
      ncmSugerido: afterNcm,
      descricaoOficialAtual: officialDesc,
      descricaoOficialSugerido: officialDesc,
      ncmAusenteAnsg: false,
      situacao: NCM_TREATMENT_LEVELS.VALIDADO,
      defects: [],
      liberadoParaIbsCbs: true,
      permiteCorrecaoMassa: false,
      corrigidoEm: nowIso,
      cstAtual: ibsApplied && applied.ibsCbsExecution?.cst ? applied.ibsCbsExecution.cst : item.cstAtual,
      cClassTribAtual: ibsApplied && applied.ibsCbsExecution?.cClassTrib ? applied.ibsCbsExecution.cClassTrib : item.cClassTribAtual,
      cstSugerido: applied.postIbsCbs?.cst || item.cstSugerido,
      cClassTribSugerido: applied.postIbsCbs?.cClassTrib || item.cClassTribSugerido,
      fundamentoLegal: applied.postIbsCbs?.fundamentoLegal || item.fundamentoLegal,
      motivo: `NCM corrigido no ANSG (${beforeNcm || "Ausente"} → ${afterNcm}) e confirmado via releitura no PostgreSQL.`,
    };
  });

  if (updatedCount === 0) return existing;

  const nextSummary = computeNcmCorrectionSummary(
    nextItems,
    Number(existing.summary?.totalProdutos || nextItems.length),
    0,
  );

  const persisted = {
    ...existing,
    updatedAt: nowIso,
    summary: nextSummary,
    items: nextItems,
  };
  await atomicWriteJson(getLatestAnalysisPath(companyId, dataDir), persisted);
  return persisted;
}

// Regras de enquadramento IBS/CBS (LC 214/2025) aplicadas SOMENTE sobre NCM já validado/corrigido
const POST_NCM_IBSCBS_RULES = [
  { re: /^(4901|4902)/, cst: "410", cClassTrib: "410008", motivo: "Imunidade constitucional: livros, jornais e periódicos (LC 214/2025, art. 9º)" },
  { re: /^(2710|2711|2207)/, cst: "620", cClassTrib: "620001", motivo: "Tributação monofásica de combustíveis (LC 214/2025, art. 172)" },
  { re: /^(1006|07133|0401|0402|0901|1507|1701|1101|1102|1106|0201|0202|0203|0207|0302|0303|0304|040510|19059090|25010020)/, cst: "200", cClassTrib: "200003", motivo: "Cesta Básica Nacional de Alimentos — Anexo I LC 214/2025 (alíquota zero)" },
  { re: /^(070[1-9]|0710|080[1-9]|0810|0407)/, cst: "200", cClassTrib: "200014", motivo: "Produtos hortícolas, frutas e ovos — Anexo XV LC 214/2025 (alíquota zero)" },
  { re: /^961900/, cst: "200", cClassTrib: "200013", motivo: "Absorventes e tampões higiênicos — Art. 147 LC 214/2025 (alíquota zero)" },
  { re: /^(3003|3004)/, cst: "200", cClassTrib: "200009", motivo: "Medicamentos registrados na Anvisa — Art. 146 / Anexo XIV LC 214/2025" },
  { re: /^(3401|3402|3306|960321|481810|28289011)/, cst: "200", cClassTrib: "200035", motivo: "Produtos de higiene pessoal e limpeza — Anexo VIII LC 214/2025 (red. 60%)" },
  { re: /^(0204|0206|0210|0403|0404|0406|1103|1104|1509|1512|1601|1602|1902|1905|2002|2005|2009)/, cst: "200", cClassTrib: "200034", motivo: "Alimentos destinados ao consumo humano — Anexo VII LC 214/2025 (red. 60%)" },
];

export function evaluatePostNcmIbsCbsRecommendation({
  ncm,
  regimePolicy,
  rtcCatalog = null,
  referenceDate = new Date().toISOString().slice(0, 10),
}) {
  const cleanNcm = String(ncm || "").replace(/\D/g, "");
  if (!/^[0-9]{8}$/.test(cleanNcm) || /^0+$/.test(cleanNcm)) {
    return {
      elegivel: false,
      cst: "",
      cClassTrib: "",
      nomeClassTrib: "",
      reducaoIbs: null,
      reducaoCbs: null,
      fundamentoLegal: "NCM inválido ou ausente — enquadramento IBS/CBS bloqueado.",
    };
  }

  let cst = "000";
  let cClassTrib = "000001";
  let motivo = "Tributação integral padrão pelo IBS e CBS (LC 214/2025, art. 14)";

  if (regimePolicy?.estrategia === "mei_dispensa") {
    cst = "410";
    cClassTrib = "410029";
    motivo = regimePolicy.fundamentoLegal || "Dispensa SIMEI / Não incidência regular (LC 123/2006 · LC 214/2025)";
  } else if (regimePolicy?.estrategia === "simples_das_2026" || regimePolicy?.estrategia === "simples_das_2027") {
    cst = "410";
    cClassTrib = "410029";
    motivo = regimePolicy.fundamentoLegal || "Simples Nacional (recolhimento pelo DAS — LC 214/2025, art. 41)";
  } else {
    const matched = POST_NCM_IBSCBS_RULES.find((r) => r.re.test(cleanNcm));
    if (matched) {
      cst = matched.cst;
      cClassTrib = matched.cClassTrib;
      motivo = matched.motivo;
    }
  }

  let nomeClassTrib = motivo;
  let reducaoIbs = 0;
  let reducaoCbs = 0;
  if (rtcCatalog?.cClassTribs?.length) {
    const found = rtcCatalog.cClassTribs.find((c) => String(c.code || c.classtrib || "").trim() === cClassTrib);
    if (found) {
      nomeClassTrib = String(found.name || found.nome || found.description || motivo).trim();
      reducaoIbs = Number(found.reducaoIbs ?? found.pRedIBS ?? 0);
      reducaoCbs = Number(found.reducaoCbs ?? found.pRedCBS ?? 0);
    }
  }

  return {
    elegivel: true,
    cst,
    cClassTrib,
    nomeClassTrib,
    reducaoIbs,
    reducaoCbs,
    fundamentoLegal: `${motivo} · Regime: ${regimePolicy?.regimeLabel || "Confirmar regime"} · Vigência ${referenceDate}`,
  };
}

async function fetchAnsgProductsForNcmCheck(connParams, companyId, { productIds = null, consultEntryXml = true, dataDir = getDataDir(), referenceDate = new Date().toISOString().slice(0, 10) } = {}) {
  const empId = Number(normalizePositiveBigIntId(companyId, "Identificador da empresa"));
  const sql = connectReadOnly(connParams);
  try {
    return await sql.begin(async (tx) => {
      await tx`SET TRANSACTION READ ONLY`;
      const [emp] = await tx`SELECT id_emp, razao, fantasia, cnpj, crt FROM public.cg_emp WHERE id_emp = ${empId} LIMIT 1`;
      if (!emp) throw new Error(`Empresa ${empId} não localizada em public.cg_emp.`);

      const savedProfile = await loadSavedCompanyProfile(empId, dataDir).catch(() => null);
      const regimePolicy = resolveCompanyRegimePolicy({
        crt: emp.crt,
        cnpj: emp.cnpj,
        savedProfile,
        referenceDate,
      });

      const activeNcmRows = await tx`
        SELECT TRIM(codigo) AS codigo, MIN(id_ncm)::text AS id_ncm
        FROM public.tb_ncm
        WHERE COALESCE(UPPER(valida), 'NAO') = 'SIM'
          AND NULLIF(TRIM(COALESCE(codigo, '')), '') IS NOT NULL
        GROUP BY TRIM(codigo)
      `;
      const ansgNcmMap = new Map(activeNcmRows.map((r) => [String(r.codigo).trim(), String(r.id_ncm)]));

      const filterIds = Array.isArray(productIds) && productIds.length > 0
        ? productIds.map((id) => normalizePositiveBigIntId(id, "Identificador do produto"))
        : null;

      const rows = filterIds
        ? await tx`
            SELECT
              p.id_prod::text AS id_prod,
              COALESCE(TRIM(p.descricao), '') AS descricao,
              COALESCE(TRIM(p.descricaor), '') AS descricaor,
              COALESCE(TRIM(p.prn_composicao), '') AS composicao,
              p.id_ncm::text AS id_ncm,
              COALESCE(TRIM(n.codigo), '') AS ncm_codigo,
              COALESCE(UPPER(TRIM(n.valida)), 'SIM') AS ncm_valida,
              COALESCE((SELECT e.ean13 FROM public.eq_prod_ean e WHERE e.id_prod = p.id_prod ORDER BY e.id_prod_ean ASC LIMIT 1), '') AS ean13,
              COALESCE(TRIM(d.descricao), COALESCE(TRIM(g.descricao), '')) AS categoria,
              COALESCE(TRIM(m.descricao), '') AS marca,
              COALESCE(TRIM(u.sigla), '') AS unidade,
              com.id_grade_trib::text AS id_grade_trib,
              (SELECT COUNT(DISTINCT c2.id_emp)::int FROM public.eq_prod_com c2 WHERE c2.id_prod = p.id_prod) AS shared_companies_count,
              COALESCE((
                SELECT cb.cst FROM public.fs_grade_trib_aliq a
                JOIN public.tb_cst_ibs_cbs cb ON cb.id_cst_ibs_cbs = a.id_cst_ibs_cbs
                WHERE a.id_grade_trib = com.id_grade_trib AND COALESCE(UPPER(a.ativo), 'SIM') = 'SIM'
                ORDER BY a.id_grade_trib_aliq ASC LIMIT 1
              ), '') AS cst_ibscbs,
              COALESCE((
                SELECT ct.classtrib FROM public.fs_grade_trib_aliq a
                JOIN public.tb_classtrib ct ON ct.id_classtrib = a.id_classtrib
                WHERE a.id_grade_trib = com.id_grade_trib AND COALESCE(UPPER(a.ativo), 'SIM') = 'SIM'
                ORDER BY a.id_grade_trib_aliq ASC LIMIT 1
              ), '') AS classtrib
            FROM public.eq_prod_com com
            JOIN public.eq_prod p ON p.id_prod = com.id_prod
            LEFT JOIN public.tb_tipo_situacao ts ON ts.id_tipo_situacao = com.id_tipo_situacao
            LEFT JOIN public.tb_ncm n ON n.id_ncm = p.id_ncm
            LEFT JOIN public.eq_dpto d ON d.id_dpto = p.id_dpto_d
            LEFT JOIN public.eq_grp g ON g.id_grp = p.id_grp
            LEFT JOIN public.eq_marca m ON m.id_marca = p.id_marca
            LEFT JOIN public.tb_unid u ON u.id_unid = p.id_unid_v
            WHERE com.id_emp = ${empId}
              AND p.id_prod = ANY(${filterIds}::bigint[])
            ORDER BY p.id_prod ASC
          `
        : await tx`
            SELECT
              p.id_prod::text AS id_prod,
              COALESCE(TRIM(p.descricao), '') AS descricao,
              COALESCE(TRIM(p.descricaor), '') AS descricaor,
              COALESCE(TRIM(p.prn_composicao), '') AS composicao,
              p.id_ncm::text AS id_ncm,
              COALESCE(TRIM(n.codigo), '') AS ncm_codigo,
              COALESCE(UPPER(TRIM(n.valida)), 'SIM') AS ncm_valida,
              COALESCE((SELECT e.ean13 FROM public.eq_prod_ean e WHERE e.id_prod = p.id_prod ORDER BY e.id_prod_ean ASC LIMIT 1), '') AS ean13,
              COALESCE(TRIM(d.descricao), COALESCE(TRIM(g.descricao), '')) AS categoria,
              COALESCE(TRIM(m.descricao), '') AS marca,
              COALESCE(TRIM(u.sigla), '') AS unidade,
              com.id_grade_trib::text AS id_grade_trib,
              (SELECT COUNT(DISTINCT c2.id_emp)::int FROM public.eq_prod_com c2 WHERE c2.id_prod = p.id_prod) AS shared_companies_count,
              COALESCE((
                SELECT cb.cst FROM public.fs_grade_trib_aliq a
                JOIN public.tb_cst_ibs_cbs cb ON cb.id_cst_ibs_cbs = a.id_cst_ibs_cbs
                WHERE a.id_grade_trib = com.id_grade_trib AND COALESCE(UPPER(a.ativo), 'SIM') = 'SIM'
                ORDER BY a.id_grade_trib_aliq ASC LIMIT 1
              ), '') AS cst_ibscbs,
              COALESCE((
                SELECT ct.classtrib FROM public.fs_grade_trib_aliq a
                JOIN public.tb_classtrib ct ON ct.id_classtrib = a.id_classtrib
                WHERE a.id_grade_trib = com.id_grade_trib AND COALESCE(UPPER(a.ativo), 'SIM') = 'SIM'
                ORDER BY a.id_grade_trib_aliq ASC LIMIT 1
              ), '') AS classtrib
            FROM public.eq_prod_com com
            JOIN public.eq_prod p ON p.id_prod = com.id_prod
            LEFT JOIN public.tb_tipo_situacao ts ON ts.id_tipo_situacao = com.id_tipo_situacao
            LEFT JOIN public.tb_ncm n ON n.id_ncm = p.id_ncm
            LEFT JOIN public.eq_dpto d ON d.id_dpto = p.id_dpto_d
            LEFT JOIN public.eq_grp g ON g.id_grp = p.id_grp
            LEFT JOIN public.eq_marca m ON m.id_marca = p.id_marca
            LEFT JOIN public.tb_unid u ON u.id_unid = p.id_unid_v
            WHERE com.id_emp = ${empId}
              AND COALESCE(UPPER(ts.descricao), 'ATIVO') = 'ATIVO'
            ORDER BY p.id_prod ASC
          `;

      let xmlEvidenceMap = new Map();
      if (consultEntryXml && rows.length > 0 && rows.length <= 200) {
        xmlEvidenceMap = await readEntryXmlNcmEvidence(tx, rows.map((r) => r.id_prod));
      }

      return {
        company: {
          id: String(emp.id_emp),
          razao: String(emp.razao || "").trim(),
          fantasia: String(emp.fantasia || "").trim(),
          cnpj: String(emp.cnpj || "").trim(),
          crt: emp.crt === null || emp.crt === undefined ? null : Number(emp.crt),
        },
        regimePolicy,
        ansgNcmMap,
        rows,
        xmlEvidenceMap,
      };
    });
  } finally {
    await sql.end({ timeout: 3 }).catch(() => {});
  }
}

export function startNcmAnalysisJob({
  connParams,
  companyId,
  productIds = null,
  referenceDate = new Date().toISOString().slice(0, 10),
  dataDir = getDataDir(),
  fetchImpl = fetch,
  actor = "sistema",
}) {
  const jobId = randomUUID();
  const startedAtMs = Date.now();
  const job = {
    jobId,
    type: "analysis",
    companyId: String(companyId),
    status: "running",
    cancelled: false,
    percent: 2,
    stage: "Iniciando verificação oficial de NCM...",
    detail: "Carregando política e tabela NCM oficial Siscomex/Classif...",
    startedAt: new Date(startedAtMs).toISOString(),
    startedAtMs,
    finishedAt: null,
    finishedAtMs: null,
    processed: 0,
    total: 0,
    summary: computeNcmCorrectionSummary([], 0, 0),
    company: null,
    regimePolicy: null,
    ncmTableStatus: null,
    items: [],
    error: null,
  };
  activeAnalysisJobs.set(jobId, job);

  void (async () => {
    try {
      const updCfg = await loadUpdateConfig(dataDir);
      const policy = updCfg.ncmPreflightPolicy;

      // 1. Validar / atualizar tabela oficial NCM
      let ncmStatus = await getNcmStatus(dataDir);
      if ((!ncmStatus.available || ncmStatus.ageHours >= 24) && policy.autoSyncOfficialNcm) {
        job.stage = "Atualizando tabela oficial NCM (Siscomex/Classif)...";
        job.percent = 8;
        try {
          await syncOfficialNcm(dataDir, fetchImpl);
        } catch {
          // Mantém última versão local íntegra se a fonte estiver offline
        }
        ncmStatus = await getNcmStatus(dataDir);
      }
      job.ncmTableStatus = ncmStatus;

      let loadedNcm = null;
      try {
        loadedNcm = await loadLocalNcm(dataDir);
      } catch {
        loadedNcm = null;
      }

      let rtcCatalog = null;
      try {
        rtcCatalog = (await loadLocalRtcCatalog(dataDir))?.catalog || null;
      } catch {
        rtcCatalog = null;
      }

      const approvedRules = await loadApprovedNcmRules(dataDir);
      if (job.cancelled) {
        job.status = "cancelled";
        job.finishedAtMs = Date.now();
        job.finishedAt = new Date(job.finishedAtMs).toISOString();
        return;
      }

      // 2. Ler produtos do ANSG
      job.stage = "Lendo produtos ativos do ANSG...";
      job.percent = 18;
      const fetched = await fetchAnsgProductsForNcmCheck(connParams, companyId, {
        productIds,
        consultEntryXml: policy.consultEntryXmlDocuments,
        dataDir,
        referenceDate,
      });

      job.company = fetched.company;
      job.regimePolicy = fetched.regimePolicy;
      job.total = fetched.rows.length;

      // 3. Consultar XMLs de entrada apenas para os produtos que apresentarem defeito de NCM (em massa, otimizado)
      const catalog = loadedNcm?.catalog || null;
      const hierarchy = loadedNcm?.hierarchy || null;
      const preliminary = [];
      const defectProductIds = [];
      const chunkSize = 250;

      for (let i = 0; i < fetched.rows.length; i += chunkSize) {
        if (job.cancelled) {
          job.status = "cancelled";
          job.finishedAtMs = Date.now();
          job.finishedAt = new Date(job.finishedAtMs).toISOString();
          return;
        }
        const slice = fetched.rows.slice(i, i + chunkSize);
        for (const r of slice) {
          const assessed = assessProductNcm({
            product: {
              id: r.id_prod,
              descricao: r.descricao,
              descricaor: r.descricaor,
              composicao: r.composicao,
              ean: r.ean13,
              idNcm: r.id_ncm,
              ncm: r.ncm_codigo,
              ncmValidaErp: r.ncm_valida !== "NAO",
              categoria: r.categoria,
              marca: r.marca,
              unidade: r.unidade,
              cstIbsCbs: r.cst_ibscbs,
              cClassTrib: r.classtrib,
            },
            catalog,
            hierarchy,
            ansgNcmMap: fetched.ansgNcmMap,
            entryXmlEvidence: fetched.xmlEvidenceMap.get(r.id_prod) || null,
            approvedRules,
            referenceDate,
            autoResearch: policy.autoResearchNcmSuggestions,
          });
          assessed.sharedCompaniesCount = Number(r.shared_companies_count || 1);
          assessed.idGradeTrib = r.id_grade_trib || "";

          // Se NCM já está VALIDADO, calcular preview de IBS/CBS vigente para o regime
          if (assessed.situacao === NCM_TREATMENT_LEVELS.VALIDADO) {
            const rec = evaluatePostNcmIbsCbsRecommendation({
              ncm: assessed.ncmAtual,
              regimePolicy: fetched.regimePolicy,
              rtcCatalog,
              referenceDate,
            });
            assessed.cstSugerido = rec.cst;
            assessed.cClassTribSugerido = rec.cClassTrib;
          } else {
            defectProductIds.push(r.id_prod);
          }
          preliminary.push(assessed);
        }
        job.processed = Math.min(fetched.rows.length, i + slice.length);
        job.percent = 20 + Math.round((job.processed / Math.max(1, fetched.rows.length)) * 65);
        job.stage = `Analisando NCMs (${job.processed.toLocaleString("pt-BR")} / ${fetched.rows.length.toLocaleString("pt-BR")})`;
        job.summary = computeNcmCorrectionSummary(preliminary, fetched.rows.length, 0);
        await new Promise((resolve) => setImmediate(resolve));
      }

      // 4. Enriquecer produtos com defeito usando XMLs de NF-e de entrada (até 200 itens por execução)
      if (policy.consultEntryXmlDocuments && defectProductIds.length > 0 && fetched.rows.length > 200 && !job.cancelled) {
        job.stage = "Consultando NF-e de entrada (evidência auxiliar) para produtos com divergência...";
        job.percent = 88;
        const sql = connectReadOnly(connParams);
        try {
          const xmlMap = await sql.begin(async (tx) => {
            await tx`SET TRANSACTION READ ONLY`;
            return readEntryXmlNcmEvidence(tx, defectProductIds.slice(0, 200));
          });
          if (xmlMap.size > 0) {
            for (let idx = 0; idx < preliminary.length; idx += 1) {
              const item = preliminary[idx];
              const ev = xmlMap.get(item.productId);
              if (!ev) continue;
              const srcRow = fetched.rows.find((r) => r.id_prod === item.productId);
              if (!srcRow) continue;
              const reAssessed = assessProductNcm({
                product: {
                  id: srcRow.id_prod,
                  descricao: srcRow.descricao,
                  descricaor: srcRow.descricaor,
                  composicao: srcRow.composicao,
                  ean: srcRow.ean13,
                  idNcm: srcRow.id_ncm,
                  ncm: srcRow.ncm_codigo,
                  ncmValidaErp: srcRow.ncm_valida !== "NAO",
                  categoria: srcRow.categoria,
                  marca: srcRow.marca,
                  unidade: srcRow.unidade,
                  cstIbsCbs: srcRow.cst_ibscbs,
                  cClassTrib: srcRow.classtrib,
                },
                catalog,
                hierarchy,
                ansgNcmMap: fetched.ansgNcmMap,
                entryXmlEvidence: ev,
                approvedRules,
                referenceDate,
                autoResearch: policy.autoResearchNcmSuggestions,
              });
              reAssessed.sharedCompaniesCount = Number(srcRow.shared_companies_count || 1);
              reAssessed.idGradeTrib = srcRow.id_grade_trib || "";
              preliminary[idx] = reAssessed;
            }
          }
        } finally {
          await sql.end({ timeout: 3 }).catch(() => {});
        }
      }

      // Preservar histórico visual de itens já corrigidos cujo NCM atual no ANSG segue igual ao corrigido
      const previousAnalysis = await loadLatestNcmAnalysis(companyId, dataDir);
      const prevById = new Map((previousAnalysis?.items || []).map((it) => [String(it.productId), it]));
      for (const item of preliminary) {
        const prev = prevById.get(String(item.productId));
        if (prev?.corrigidoEm && item.situacao === NCM_TREATMENT_LEVELS.VALIDADO && prev.ncmAtual === item.ncmAtual) {
          item.corrigidoEm = prev.corrigidoEm;
          item.ncmAnterior = prev.ncmAnterior || "";
        }
      }

      // Se foi reanálise parcial (produtos selecionados) e já existe análise completa salva, mesclar em vez de sobrescrever tudo
      let finalItems = preliminary;
      let finalTotal = fetched.rows.length;
      if (Array.isArray(productIds) && productIds.length > 0 && previousAnalysis?.items?.length) {
        const updatedMap = new Map(preliminary.map((it) => [String(it.productId), it]));
        const merged = previousAnalysis.items.map((oldItem) => updatedMap.get(String(oldItem.productId)) || oldItem);
        const existingSet = new Set(previousAnalysis.items.map((it) => String(it.productId)));
        for (const it of preliminary) {
          if (!existingSet.has(String(it.productId))) merged.push(it);
        }
        finalItems = merged;
        finalTotal = Math.max(Number(previousAnalysis.summary?.totalProdutos || merged.length), merged.length);
      } else {
        // Ordenar: defeituosos / pendentes primeiro para ação rápida do operador
        const priority = {
          [NCM_TREATMENT_LEVELS.CORRECAO_SEGURA]: 0,
          [NCM_TREATMENT_LEVELS.REVISAO_NECESSARIA]: 1,
          [NCM_TREATMENT_LEVELS.BLOQUEADO]: 2,
          [NCM_TREATMENT_LEVELS.VALIDADO]: 3,
        };
        finalItems.sort((a, b) => (priority[a.situacao] ?? 9) - (priority[b.situacao] ?? 9) || Number(a.productId) - Number(b.productId));
      }

      job.items = finalItems;
      job.summary = computeNcmCorrectionSummary(finalItems, finalTotal, 0);
      job.percent = 100;
      job.stage = "Análise de NCM concluída";
      job.detail = `${job.summary.ncmsValidos} válido(s) · ${job.summary.ncmsIncorretos + job.summary.ncmsAusentes} com divergência · ${job.summary.produtosLiberadosIbsCbs} liberado(s) para IBS/CBS`;
      job.finishedAtMs = Date.now();
      job.finishedAt = new Date(job.finishedAtMs).toISOString();

      const persisted = {
        schemaVersion: 1,
        companyId: String(companyId),
        referenceDate,
        analyzedAt: job.finishedAt,
        company: job.company,
        regimePolicy: job.regimePolicy,
        ncmTableStatus: job.ncmTableStatus,
        summary: job.summary,
        items: finalItems,
      };
      await atomicWriteJson(getLatestAnalysisPath(companyId, dataDir), persisted);

      await appendAuditLog(
        {
          category: "correcao_ncm",
          action: "analisar_ncm",
          actor,
          message: `Análise NCM concluída (${fetched.rows.length} produtos): ${job.summary.ncmsValidos} válidos, ${job.summary.ncmsIncorretos} incorretos, ${job.summary.ncmsAusentes} ausentes, ${job.summary.produtosBloqueados} bloqueados.`,
        },
        dataDir,
      );
      job.status = "completed";
    } catch (err) {
      job.status = "failed";
      job.error = err instanceof Error ? err.message : "Erro ao analisar NCMs no ANSG.";
      job.stage = "Análise interrompida com erro";
      job.detail = job.error;
      job.finishedAtMs = Date.now();
      job.finishedAt = new Date(job.finishedAtMs).toISOString();
    }
  })();

  return getNcmAnalysisJobView(jobId);
}

export function getNcmAnalysisJobView(jobId) {
  const job = activeAnalysisJobs.get(jobId);
  if (!job) return null;
  return {
    jobId: job.jobId,
    type: job.type,
    companyId: job.companyId,
    status: job.status,
    percent: job.percent,
    stage: job.stage,
    detail: job.detail,
    processed: job.processed,
    total: job.total,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    elapsedMs: (job.finishedAtMs ?? Date.now()) - job.startedAtMs,
    company: job.company,
    regimePolicy: job.regimePolicy,
    ncmTableStatus: job.ncmTableStatus,
    summary: job.summary,
    items: job.status === "completed" ? job.items : [],
    error: job.error,
  };
}

export function cancelNcmJob(jobId) {
  const job = activeAnalysisJobs.get(jobId) || activeApplyJobs.get(jobId);
  if (!job) return null;
  job.cancelled = true;
  if (job.status === "running") {
    job.stage = "Cancelando processamento...";
  }
  return job.type === "analysis" ? getNcmAnalysisJobView(jobId) : getNcmApplyJobView(jobId);
}

/**
 * Pesquisa detalhada de NCM para 1 produto (usada no botão "Pesquisar NCM correto").
 */
export async function researchSingleProductNcm({
  connParams,
  companyId,
  productId,
  customQuery = "",
  referenceDate = new Date().toISOString().slice(0, 10),
  dataDir = getDataDir(),
}) {
  const loadedNcm = await loadLocalNcm(dataDir).catch(() => null);
  const approvedRules = await loadApprovedNcmRules(dataDir);
  const fetched = await fetchAnsgProductsForNcmCheck(connParams, companyId, {
    productIds: [productId],
    consultEntryXml: true,
    dataDir,
    referenceDate,
  });
  const row = fetched.rows[0];
  if (!row) throw new Error(`Produto ${productId} não localizado na empresa ${companyId}.`);

  const assessed = assessProductNcm({
    product: {
      id: row.id_prod,
      descricao: customQuery ? `${row.descricao} ${customQuery}` : row.descricao,
      descricaor: row.descricaor,
      composicao: row.composicao,
      ean: row.ean13,
      idNcm: row.id_ncm,
      ncm: row.ncm_codigo,
      ncmValidaErp: row.ncm_valida !== "NAO",
      categoria: row.categoria,
      marca: row.marca,
      unidade: row.unidade,
      cstIbsCbs: row.cst_ibscbs,
      cClassTrib: row.classtrib,
    },
    catalog: loadedNcm?.catalog || null,
    hierarchy: loadedNcm?.hierarchy || null,
    ansgNcmMap: fetched.ansgNcmMap,
    entryXmlEvidence: fetched.xmlEvidenceMap.get(row.id_prod) || null,
    approvedRules,
    referenceDate,
    autoResearch: true,
  });
  assessed.sharedCompaniesCount = Number(row.shared_companies_count || 1);
  assessed.idGradeTrib = row.id_grade_trib || "";

  return {
    product: assessed,
    company: fetched.company,
    regimePolicy: fetched.regimePolicy,
    xmlEvidence: fetched.xmlEvidenceMap.get(row.id_prod) || null,
  };
}

/**
 * Executa correção controlada de NCM (individual ou em massa) seguindo as 18 etapas:
 * - Valida NCM oficial na tabela Siscomex/Classif
 * - Cria proposta + aprovação formal vinculada ao operador
 * - Cria backup obrigatório SHA-256 preservando id_ncm original (inclusive NULL)
 * - Grava no ANSG em transação com bloqueio FOR UPDATE (nunca altera registro compartilhado em tb_ncm)
 * - Relê o produto diretamente do PostgreSQL para confirmar gravação
 * - Executa NOVA análise IBS/CBS com o NCM corrigido + inspeção de grade compartilhada
 */
export async function executeNcmCorrectionItems({
  companyId,
  items = [],
  executor,
  actor,
  role,
  referenceDate = new Date().toISOString().slice(0, 10),
  allowCreateMissingNcm = false,
  saveAsApprovedRule = true,
  applyIbsCbsAfter = false,
  dryRun = false,
  dataDir = getDataDir(),
  env = process.env,
  regimePolicy = null,
  onProgress = null,
  isCancelled = () => false,
}) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("Selecione ao menos um produto com NCM alvo para correção.");
  }

  const loadedNcm = await loadLocalNcm(dataDir).catch(() => null);
  if (!loadedNcm?.catalog?.entries?.length) {
    throw new Error("Tabela NCM oficial indisponível. Atualize a tabela oficial antes de corrigir NCMs.");
  }
  const rtcCatalog = (await loadLocalRtcCatalog(dataDir).catch(() => null))?.catalog || null;

  const results = [];
  let succeeded = 0;
  let failed = 0;
  let ibsCbsUpdated = 0;
  let ibsCbsPendingApproval = 0;

  for (let i = 0; i < items.length; i += 1) {
    if (isCancelled()) break;
    const reqItem = items[i];
    const prodId = String(reqItem.productId || "").trim();
    const targetNcm = String(reqItem.targetNcm || "").replace(/\D/g, "");
    const legalBasis = String(reqItem.legalBasis || "Tabela NCM Oficial Siscomex/Classif · RGI 1").trim();

    if (typeof onProgress === "function") {
      onProgress({
        processed: i,
        total: items.length,
        succeeded,
        failed,
        currentProductId: prodId,
      });
    }

    try {
      // 1. Ler produto real do PostgreSQL antes da alteração
      const liveBefore = await executor.readCurrentProduct(companyId, prodId);
      if (!liveBefore) {
        throw new Error(`Produto ${prodId} não localizado no ANSG para a empresa ${companyId}.`);
      }

      const changes = [
        {
          field: "ncm",
          table: "public.eq_prod",
          beforeValue: liveBefore.ncm || "",
          afterValue: targetNcm,
        },
      ];

      // 2. Validar NCM alvo na tabela oficial
      const preflight = validateNcmPreflight({
        changes,
        currentRecord: liveBefore,
        catalog: loadedNcm.catalog,
        referenceDate,
      });

      // 3. Criar proposta formal, aprovar pelo operador e executar com backup obrigatório
      const created = await createProposal(
        {
          companyId,
          productId: prodId,
          productDescription: reqItem.descricao || preflight.official.description,
          ean: reqItem.ean || "",
          changes,
          legalBasis,
          effectiveDate: referenceDate,
          allowCreateMissingNcm: Boolean(allowCreateMissingNcm || reqItem.allowCreateMissingNcm),
          authorizedProductScope: reqItem.authorizedProductScope || undefined,
          actor,
        },
        dataDir,
      );

      const approved = await approveProposal(companyId, created.id, { actor, role }, dataDir);

      const applied = await applyApprovedProposal({
        companyId,
        proposalId: approved.id,
        actor,
        role,
        executor,
        dryRun,
        today: referenceDate,
        dataDir,
        env,
        validateNcm: async (args) => validateNcmPreflight({ ...args, catalog: loadedNcm.catalog }),
      });

      // 4. Reler produto diretamente do PostgreSQL e confirmar gravação do novo NCM
      const liveAfter = dryRun ? { ...liveBefore, ncm: targetNcm } : await executor.readCurrentProduct(companyId, prodId);
      if (!dryRun && String(liveAfter?.ncm || "").trim() !== targetNcm) {
        throw new Error(`Releitura pós-gravação divergiu para produto ${prodId} (esperado ${targetNcm}, lido ${liveAfter?.ncm || ""}).`);
      }

      if (!dryRun && saveAsApprovedRule && reqItem.descricao) {
        await saveApprovedNcmRule(
          {
            companyId,
            descricao: reqItem.descricao,
            categoria: reqItem.categoria || "",
            ean: reqItem.ean || "",
            targetNcm,
            officialDescription: preflight.official.description,
            legalBasis,
            validFrom: preflight.official.validFrom,
            validTo: preflight.official.validTo,
            approvedBy: actor,
          },
          dataDir,
        );
      }

      // 5. Executar NOVA análise tributária IBS/CBS exclusivamente com o NCM corrigido
      const postIbsCbs = evaluatePostNcmIbsCbsRecommendation({
        ncm: liveAfter.ncm,
        regimePolicy,
        rtcCatalog,
        referenceDate,
      });

      const gradeContext =
        typeof executor.inspectGradeContext === "function"
          ? await executor.inspectGradeContext(companyId, prodId)
          : null;

      let ibsCbsExecution = null;
      if (applyIbsCbsAfter && postIbsCbs.elegivel) {
        const needsChange =
          String(liveAfter.cstIbsCbs || "").trim() !== postIbsCbs.cst ||
          String(liveAfter.cClassTrib || "").trim() !== postIbsCbs.cClassTrib;

        if (!needsChange) {
          ibsCbsExecution = { status: "sem_alteracao", message: "IBS/CBS já compatível com o NCM corrigido." };
        } else if (!gradeContext?.activeLines?.length) {
          ibsCbsPendingApproval += 1;
          ibsCbsExecution = { status: "bloqueado", message: "Produto sem grade tributária ativa em fs_grade_trib_aliq." };
        } else if (gradeContext.sharedCompaniesCount > 1) {
          ibsCbsPendingApproval += 1;
          ibsCbsExecution = {
            status: "bloqueado_grade_compartilhada",
            message: `Grade ${gradeContext.idGradeTrib} compartilhada por ${gradeContext.sharedCompaniesCount} empresas. Separar grade no Nereus.`,
            gradeContext,
          };
        } else if (gradeContext.sharedProductsCount > 1 && (!gradeContext.isHomogeneousNcm || reqItem.authorizedGradeScope !== gradeContext.scopeHash)) {
          ibsCbsPendingApproval += 1;
          ibsCbsExecution = {
            status: "aguardando_aprovacao_grade",
            message: `Grade ${gradeContext.idGradeTrib} compartilhada por ${gradeContext.sharedProductsCount} produtos (${gradeContext.distinctNcmsCount} NCM(s)). Revisão de impacto obrigatória antes de gravar IBS/CBS.`,
            gradeContext,
          };
        } else {
          // Aplicar IBS/CBS após NCM validado e reanalisado
          const ibsProposal = await createProposal(
            {
              companyId,
              productId: prodId,
              productDescription: reqItem.descricao || preflight.official.description,
              ean: reqItem.ean || "",
              changes: [
                { field: "cstIbsCbs", table: "public.fs_grade_trib_aliq", beforeValue: liveAfter.cstIbsCbs || "", afterValue: postIbsCbs.cst },
                { field: "cClassTrib", table: "public.fs_grade_trib_aliq", beforeValue: liveAfter.cClassTrib || "", afterValue: postIbsCbs.cClassTrib },
              ],
              legalBasis: postIbsCbs.fundamentoLegal,
              effectiveDate: referenceDate,
              authorizedGradeScope: gradeContext.sharedProductsCount > 1 ? gradeContext.scopeHash : undefined,
              actor,
            },
            dataDir,
          );
          const ibsApproved = await approveProposal(companyId, ibsProposal.id, { actor, role }, dataDir);
          const ibsApplied = await applyApprovedProposal({
            companyId,
            proposalId: ibsApproved.id,
            actor,
            role,
            executor,
            dryRun,
            today: referenceDate,
            dataDir,
            env,
            validateNcm: async (args) => validateNcmPreflight({ ...args, catalog: loadedNcm.catalog }),
          });
          ibsCbsUpdated += 1;
          ibsCbsExecution = {
            status: dryRun ? "simulado" : "aplicado",
            executionId: ibsApplied.executionId || null,
            cst: postIbsCbs.cst,
            cClassTrib: postIbsCbs.cClassTrib,
            message: dryRun ? "IBS/CBS simulado após correção de NCM." : "IBS/CBS gravado e conferido no ANSG.",
          };
        }
      }

      succeeded += 1;
      results.push({
        productId: prodId,
        ok: true,
        dryRun,
        beforeNcm: liveBefore.ncm || "",
        afterNcm: liveAfter.ncm || targetNcm,
        officialDescription: preflight.official.description,
        executionId: applied.executionId || null,
        postIbsCbs,
        gradeContext,
        ibsCbsExecution,
        message: dryRun
          ? `Simulação NCM ${liveBefore.ncm || "(vazio)"} → ${targetNcm} aprovada sem conflitos.`
          : `NCM ${liveBefore.ncm || "(vazio)"} → ${targetNcm} gravado e confirmado no PostgreSQL.`,
      });
    } catch (err) {
      failed += 1;
      results.push({
        productId: prodId,
        ok: false,
        dryRun,
        targetNcm,
        error: err instanceof Error ? err.message : "Falha ao corrigir NCM.",
      });
    }
  }

  if (typeof onProgress === "function") {
    onProgress({
      processed: results.length,
      total: items.length,
      succeeded,
      failed,
      currentProductId: null,
    });
  }

  if (!dryRun && succeeded > 0) {
    await syncLatestNcmAnalysisAfterApply({
      companyId,
      applyResults: results,
      dataDir,
    }).catch(() => {});
  }

  return {
    ok: failed === 0,
    dryRun,
    total: items.length,
    processed: results.length,
    succeeded,
    failed,
    ibsCbsUpdated,
    ibsCbsPendingApproval,
    results,
  };
}

export function startNcmApplyJob(options) {
  const jobId = randomUUID();
  const startedAtMs = Date.now();
  const job = {
    jobId,
    type: "apply",
    companyId: String(options.companyId),
    status: "running",
    cancelled: false,
    percent: 2,
    stage: options.applyIbsCbsAfter
      ? "Corrigindo NCMs e reanalisando IBS/CBS..."
      : "Corrigindo NCMs aprovados no ANSG...",
    detail: `0 de ${options.items?.length || 0} produto(s)`,
    processed: 0,
    total: options.items?.length || 0,
    succeeded: 0,
    failed: 0,
    startedAt: new Date(startedAtMs).toISOString(),
    startedAtMs,
    finishedAt: null,
    finishedAtMs: null,
    result: null,
    error: null,
  };
  activeApplyJobs.set(jobId, job);

  void executeNcmCorrectionItems({
    ...options,
    isCancelled: () => job.cancelled,
    onProgress: ({ processed, total, succeeded, failed, currentProductId }) => {
      job.processed = processed;
      job.total = total;
      job.succeeded = succeeded;
      job.failed = failed;
      job.percent = total > 0 ? Math.min(99, Math.max(5, Math.round((processed / total) * 100))) : 100;
      job.detail = currentProductId
        ? `Processando produto ${currentProductId} (${processed}/${total}) · ${succeeded} ok, ${failed} falha(s)`
        : `${processed}/${total} · ${succeeded} sucesso(s), ${failed} falha(s)`;
    },
  })
    .then((res) => {
      job.result = res;
      job.processed = res.processed;
      job.succeeded = res.succeeded;
      job.failed = res.failed;
      job.percent = 100;
      job.status = job.cancelled ? "cancelled" : "completed";
      job.stage = job.cancelled ? "Processamento cancelado pelo operador" : "Correção concluída";
      job.detail = `${res.succeeded} corrigido(s), ${res.failed} falha(s)${res.ibsCbsUpdated ? `, ${res.ibsCbsUpdated} IBS/CBS atualizado(s)` : ""}`;
      job.finishedAtMs = Date.now();
      job.finishedAt = new Date(job.finishedAtMs).toISOString();
    })
    .catch((err) => {
      job.status = "failed";
      job.error = err instanceof Error ? err.message : "Falha na correção em massa de NCM.";
      job.stage = "Operação interrompida com erro";
      job.detail = job.error;
      job.finishedAtMs = Date.now();
      job.finishedAt = new Date(job.finishedAtMs).toISOString();
    });

  return getNcmApplyJobView(jobId);
}

export function getNcmApplyJobView(jobId) {
  const job = activeApplyJobs.get(jobId);
  if (!job) return null;
  return {
    jobId: job.jobId,
    type: job.type,
    companyId: job.companyId,
    status: job.status,
    percent: job.percent,
    stage: job.stage,
    detail: job.detail,
    processed: job.processed,
    total: job.total,
    succeeded: job.succeeded,
    failed: job.failed,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    elapsedMs: (job.finishedAtMs ?? Date.now()) - job.startedAtMs,
    result: job.result,
    error: job.error,
  };
}

export function exportNcmCorrectionCsv(analysis) {
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const headers = [
    "Codigo Produto",
    "EAN/GTIN",
    "Descricao",
    "Categoria",
    "NCM Atual",
    "NCM Sugerido",
    "Descricao Oficial Novo NCM",
    "CST Atual",
    "CST Sugerido",
    "cClassTrib Atual",
    "cClassTrib Sugerido",
    "Fundamentacao Legal",
    "Situacao",
    "Liberado IBS/CBS",
    "Motivo",
  ];
  const lines = [headers.map(esc).join(";")];
  for (const it of analysis?.items || []) {
    lines.push(
      [
        it.productId,
        it.ean,
        it.descricao,
        it.categoria,
        it.ncmAtual,
        it.ncmSugerido,
        it.descricaoOficialSugerido,
        it.cstAtual,
        it.cstSugerido,
        it.cClassTribAtual,
        it.cClassTribSugerido,
        it.fundamentoLegal,
        it.situacao,
        it.liberadoParaIbsCbs ? "SIM" : "NAO",
        it.motivo,
      ]
        .map(esc)
        .join(";"),
    );
  }
  return `\uFEFF${lines.join("\r\n")}`;
}
