import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { normalizeNcm } from "../src/services/fiscal-local-core.js";
import { inspectFiscalCodes, NCM_OFFICIAL_URL, searchNcm } from "../src/services/fiscal-reference.ts";
import { getDataDir } from "./store.mjs";

export const NCM_TREATMENT_LEVELS = {
  VALIDADO: "VALIDADO",
  CORRECAO_SEGURA: "CORRECAO_SEGURA",
  REVISAO_NECESSARIA: "REVISAO_NECESSARIA",
  BLOQUEADO: "BLOQUEADO",
};

export const NCM_DEFECT_CODES = {
  VAZIO: "ncm_vazio",
  ZERADO: "ncm_zerado",
  INVALIDO: "ncm_invalido",
  INEXISTENTE: "ncm_inexistente",
  EXTINTO: "ncm_extinto",
  VIGENCIA_FUTURA: "ncm_vigencia_futura",
  INATIVO_ANSG: "ncm_inativo_ansg",
  AUSENTE_ANSG: "ncm_ausente_ansg",
  INCOMPATIVEL_MERCADORIA: "ncm_incompativel_mercadoria",
  DESCRICAO_INSUFICIENTE: "descricao_insuficiente",
  FONTE_INDISPONIVEL: "fonte_oficial_indisponivel",
};

const STOP_WORDS = new Set([
  "DE", "DA", "DO", "DAS", "DOS", "COM", "SEM", "PARA", "POR", "EM", "NO", "NA",
  "NOS", "NAS", "UM", "UMA", "UN", "UND", "UNID", "UNIDADE", "PC", "PCA", "CX",
  "CAIXA", "PCT", "PACOTE", "FD", "FARDO", "KG", "GR", "MG", "ML", "LT", "CM",
  "MM", "MT", "M", "G", "L", "X", "C", "S", "TIPO", "REF", "COD", "MOD", "NEW",
  "PRO", "PLUS", "EXTRA", "SUPER", "GRANDE", "PEQUENO", "MEDIO", "PRETO", "BRANCO",
  "AZUL", "VERMELHO", "VERDE", "AMARELO", "TRANSPARENTE", "COR", "CORES",
]);

// Contradições inequívocas entre capítulos oficiais da NCM e o domínio comercial do produto.
// Não substituem classificação técnica; servem apenas para sinalizar incompatibilidade evidente
// para revisão fiscal obrigatória.
const CHAPTER_CONTRADICTIONS = [
  {
    chapters: new Set(["01"]),
    chapterLabel: "Capítulo 01 (Animais vivos)",
    conflictTerms: [
      "BOBINA", "PAPEL", "SACOLA", "PLASTICO", "EMBALAGEM", "COPO", "FITA",
      "ETIQUETA", "FILME", "STRETCH", "CAIXA", "DETERGENTE", "SABAO", "SABONETE",
      "SHAMPOO", "ALCOOL", "PARAFUSO", "CABO", "LAMPADA", "CARREGADOR", "CELULAR",
      "REFRIGERANTE", "CERVEJA", "ARROZ", "FEIJAO", "ACUCAR", "CAFE", "OLEO",
      "BISCOITO", "MACARRAO", "LEITE", "PRATO", "TALHER", "GUARDANAPO", "MARMITA",
      "BANDEJA", "SACO", "LIXO", "DESCARTAVEL", "ISOPOR", "ALUMINIO", "POTE",
    ],
  },
  {
    chapters: new Set(["02", "03", "04"]),
    chapterLabel: "Capítulos 02–04 (Carnes, peixes, laticínios e ovos)",
    conflictTerms: [
      "BOBINA", "SACOLA", "PLASTICO", "EMBALAGEM", "FITA", "ETIQUETA", "STRETCH",
      "DETERGENTE", "DESINFETANTE", "AGUA SANITARIA", "PARAFUSO", "LAMPADA", "CABO",
      "POTE", "COPO DESCARTAVEL", "SACO LIXO", "ISOPOR", "PAPELAO",
    ],
  },
  {
    chapters: new Set(["27"]),
    chapterLabel: "Capítulo 27 (Combustíveis e óleos minerais)",
    conflictTerms: [
      "ARROZ", "FEIJAO", "LEITE", "CAFE", "ACUCAR", "BISCOITO", "MACARRAO",
      "BOBINA", "PAPEL", "ETIQUETA", "COPO", "PRATO", "GUARDANAPO", "FRALDA",
    ],
  },
  {
    chapters: new Set(["30"]),
    chapterLabel: "Capítulo 30 (Produtos farmacêuticos)",
    conflictTerms: [
      "SACOLA", "BOBINA", "PAPELAO", "FILME STRETCH", "FITA ADESIVA", "PARAFUSO",
      "MARMITA", "COPO DESCARTAVEL", "SACO LIXO", "ARROZ", "FEIJAO", "REFRIGERANTE",
    ],
  },
  {
    chapters: new Set(["84", "85", "87"]),
    chapterLabel: "Capítulos 84, 85 e 87 (Máquinas, elétricos e veículos)",
    conflictTerms: [
      "ARROZ", "FEIJAO", "ACUCAR", "CAFE", "LEITE", "QUEIJO", "CARNE", "FRANGO",
      "BISCOITO", "MACARRAO", "FARINHA", "DETERGENTE", "SABAO", "SHAMPOO",
      "GUARDANAPO", "PAPEL HIGIENICO", "COPO DESCARTAVEL", "SACOLA PLASTICA",
    ],
  },
];

export function defaultNcmPreflightPolicy() {
  return {
    schemaVersion: 1,
    validateNcmBeforeIbsCbs: true, // obrigatório
    autoSyncOfficialNcm: true,
    autoResearchNcmSuggestions: true,
    allowBulkCorrectionWithApproval: true,
    consultEntryXmlDocuments: true,
    blockIbsCbsOnInvalidNcm: true, // obrigatório
    mandatoryBackupBeforeWrite: true, // obrigatório
    recordAuditHistory: true, // obrigatório
    revalidateAfterWrite: true, // obrigatório
  };
}

export function normalizeNcmPreflightPolicy(input = {}) {
  const base = defaultNcmPreflightPolicy();
  const src = input && typeof input === "object" ? input : {};
  return {
    schemaVersion: 1,
    // Invariantes obrigatórias de segurança — nunca podem ser desativadas
    validateNcmBeforeIbsCbs: true,
    blockIbsCbsOnInvalidNcm: true,
    mandatoryBackupBeforeWrite: true,
    recordAuditHistory: true,
    revalidateAfterWrite: true,
    // Preferências operacionais configuráveis
    autoSyncOfficialNcm: src.autoSyncOfficialNcm !== undefined ? Boolean(src.autoSyncOfficialNcm) : base.autoSyncOfficialNcm,
    autoResearchNcmSuggestions: src.autoResearchNcmSuggestions !== undefined ? Boolean(src.autoResearchNcmSuggestions) : base.autoResearchNcmSuggestions,
    allowBulkCorrectionWithApproval: src.allowBulkCorrectionWithApproval !== undefined ? Boolean(src.allowBulkCorrectionWithApproval) : base.allowBulkCorrectionWithApproval,
    consultEntryXmlDocuments: src.consultEntryXmlDocuments !== undefined ? Boolean(src.consultEntryXmlDocuments) : base.consultEntryXmlDocuments,
  };
}

export function normalizeTextForMatching(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractSignificantTokens(value) {
  const norm = normalizeTextForMatching(value);
  if (!norm) return [];
  return [...new Set(
    norm
      .split(" ")
      .filter((t) => t.length >= 3 && !STOP_WORDS.has(t) && !/^\d+$/.test(t)),
  )];
}

export function requiresNcmPreflight(changes = []) {
  return changes.some((c) => ["ncm", "cstIbsCbs", "cClassTrib"].includes(c.field));
}

export function validateNcmPreflight({ changes, currentRecord, catalog, referenceDate }) {
  if (!requiresNcmPreflight(changes)) return null;
  if (!catalog?.entries?.length) {
    throw new Error("Tabela NCM oficial indisponível. Sincronize antes da atualização fiscal.");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(referenceDate)) {
    throw new Error("Data de referência NCM inválida.");
  }
  const ncmChanges = changes.filter((c) => c.field === "ncm");
  if (ncmChanges.length > 1) {
    throw new Error("A proposta contém mais de uma alteração de NCM.");
  }
  const currentRaw = String(currentRecord?.ncm ?? "").trim();
  const current = normalizeNcm(currentRaw);
  const targetRaw = ncmChanges.length ? String(ncmChanges[0].afterValue ?? "").trim() : currentRaw;
  const target = normalizeNcm(targetRaw);

  if (!target || /^0+$/.test(target)) {
    throw new Error("NCM ausente, inválido ou não vigente na tabela oficial. Corrija e aprove o NCM antes de atualizar IBS/CBS.");
  }

  const official = catalog.entries.find(
    (e) => e.code === target && e.validFrom <= referenceDate && e.validTo >= referenceDate,
  );
  if (!official) {
    throw new Error("NCM ausente, inválido ou não vigente na tabela oficial. Corrija e aprove o NCM antes de atualizar IBS/CBS.");
  }
  if (changes.some((c) => c.field === "cstIbsCbs" || c.field === "cClassTrib") && ncmChanges.length && current !== target) {
    throw new Error("Aplique primeiro a correção de NCM e refaça a análise IBS/CBS com o novo código.");
  }
  return { expectedNcm: currentRaw, target, official };
}

function buildHierarchySummary(code, hierarchy) {
  if (!code || !hierarchy) return [];
  const levels = [];
  for (const prefix of [code.slice(0, 2), code.slice(0, 4), code.slice(0, 5), code.slice(0, 6), code]) {
    const node = hierarchy.get(prefix);
    if (node && !levels.some((l) => l.code === node.code)) {
      levels.push(node);
    }
  }
  return levels;
}

function detectDescriptionContradiction(ncmCode, productTextNormalized) {
  if (!ncmCode || !productTextNormalized) return null;
  const chapter = ncmCode.slice(0, 2);
  for (const rule of CHAPTER_CONTRADICTIONS) {
    if (!rule.chapters.has(chapter)) continue;
    const matched = rule.conflictTerms.find((term) => {
      if (term.includes(" ")) return productTextNormalized.includes(term);
      return productTextNormalized.split(" ").includes(term);
    });
    if (matched) {
      return {
        chapter,
        chapterLabel: rule.chapterLabel,
        matchedTerm: matched,
        message: `NCM ${ncmCode} pertence ao ${rule.chapterLabel}, incompatível com a mercadoria descrita ("${matched}").`,
      };
    }
  }
  return null;
}

function searchOfficialCandidatesByTokens(catalog, hierarchy, product, referenceDate, limit = 6) {
  if (!catalog?.entries?.length) return [];
  const textParts = [
    product.descricao || product.description || "",
    product.descricaoComplementar || product.descricaor || "",
    product.composicao || "",
    product.categoria || product.grupo || product.departamento || "",
    product.finalidade || "",
  ];
  const combined = textParts.filter(Boolean).join(" ");
  const tokens = extractSignificantTokens(combined);
  if (tokens.length === 0) return [];

  // 1) Busca direta pelas 2 primeiras palavras significativas via searchNcm
  const scored = new Map();
  const queries = [
    tokens.slice(0, 3).join(" "),
    tokens.slice(0, 2).join(" "),
    ...tokens.slice(0, 3),
  ].filter((q) => q.length >= 3);

  const activeEntries = catalog.entries.filter(
    (e) => e.validFrom <= referenceDate && e.validTo >= referenceDate,
  );

  for (const q of queries) {
    const hits = searchNcm({ ...catalog, entries: activeEntries }, q, 20);
    for (const hit of hits) {
      const descNorm = normalizeTextForMatching(hit.description);
      const levels = buildHierarchySummary(hit.code, hierarchy);
      const hierarchyNorm = normalizeTextForMatching(levels.map((l) => l.description).join(" "));
      let matchedTokens = 0;
      for (const tok of tokens) {
        if (descNorm.includes(tok) || hierarchyNorm.includes(tok)) matchedTokens += 1;
      }
      if (matchedTokens === 0) continue;
      const prev = scored.get(hit.code);
      if (!prev || matchedTokens > prev.matchedTokens) {
        scored.set(hit.code, {
          code: hit.code,
          formatted: hit.formatted,
          description: hit.description,
          validFrom: hit.validFrom,
          validTo: hit.validTo,
          act: hit.act || catalog.act || "Tabela NCM Oficial Classif/Siscomex",
          hierarchy: levels.map((l) => `${l.formatted}: ${l.description}`),
          matchedTokens,
          totalTokens: tokens.length,
          source: "Siscomex Classif / Tabela Oficial NCM (RGI 1 / NESH)",
          evidenciaTipo: "referencia_oficial_descricao",
        });
      }
    }
  }

  return [...scored.values()]
    .sort((a, b) => b.matchedTokens - a.matchedTokens || a.code.localeCompare(b.code))
    .slice(0, limit);
}

export function buildRuleMatchKey(product) {
  const desc = normalizeTextForMatching(product.descricao || product.description || "");
  const cat = normalizeTextForMatching(product.categoria || product.grupo || "");
  return `${desc}|${cat}`;
}

export async function loadApprovedNcmRules(dataDir = getDataDir()) {
  const filePath = join(dataDir, "ncm-approved-rules.json");
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.rules) ? parsed.rules : [];
  } catch {
    return [];
  }
}

export async function saveApprovedNcmRule(ruleInput, dataDir = getDataDir()) {
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const filePath = join(dataDir, "ncm-approved-rules.json");
  const existing = await loadApprovedNcmRules(dataDir);
  const targetNcm = normalizeNcm(String(ruleInput.targetNcm || "").trim());
  if (!targetNcm) throw new Error("NCM de destino inválido para registro de regra aprovada.");

  const matchKey = buildRuleMatchKey(ruleInput);
  const ean = String(ruleInput.ean || "").trim();
  const rule = {
    id: randomUUID(),
    companyId: String(ruleInput.companyId || ""),
    matchKey,
    descricaoNormalizada: normalizeTextForMatching(ruleInput.descricao || ""),
    categoriaNormalizada: normalizeTextForMatching(ruleInput.categoria || ""),
    ean: ean && inspectFiscalCodes(ean, "", "").barcode === "digito_valido" ? ean : "",
    targetNcm,
    officialDescription: String(ruleInput.officialDescription || "").trim(),
    legalBasis: String(ruleInput.legalBasis || "Tabela NCM Oficial Classif / RGI 1").trim(),
    validFrom: String(ruleInput.validFrom || ""),
    validTo: String(ruleInput.validTo || "9999-12-31"),
    approvedBy: String(ruleInput.approvedBy || "administrador"),
    approvedAt: new Date().toISOString(),
    active: true,
  };

  const filtered = existing.filter(
    (r) => !(r.companyId === rule.companyId && r.matchKey === rule.matchKey && r.ean === rule.ean),
  );
  filtered.unshift(rule);

  const tmp = `${filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify({ schemaVersion: 1, rules: filtered.slice(0, 5000) }, null, 2), {
      flag: "wx",
      mode: 0o600,
      encoding: "utf8",
    });
    await rename(tmp, filePath);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
  return rule;
}

/**
 * Avalia integralmente o NCM de um produto segundo os 4 níveis obrigatórios:
 * VALIDADO, CORRECAO_SEGURA, REVISAO_NECESSARIA ou BLOQUEADO.
 * Não usa percentuais arbitrários de confiança para autorizar gravações.
 */
export function assessProductNcm({
  product,
  catalog = null,
  hierarchy = null,
  ansgNcmMap = null,
  entryXmlEvidence = null,
  approvedRules = [],
  referenceDate = new Date().toISOString().slice(0, 10),
  autoResearch = true,
}) {
  const id = String(product.id ?? product.id_prod ?? "").trim();
  const descricao = String(product.descricao ?? product.description ?? "").trim();
  const descricaoComplementar = String(product.descricaoComplementar ?? product.descricaor ?? "").trim();
  const ean = String(product.ean ?? product.gtin ?? "").trim();
  const categoria = String(product.categoria ?? product.grupo ?? product.departamento ?? "").trim();
  const marca = String(product.marca ?? "").trim();
  const fabricante = String(product.fabricante ?? "").trim();
  const unidade = String(product.unidade ?? "").trim();
  const ncmRaw = String(product.ncm ?? "").trim();
  const ncmNorm = normalizeNcm(ncmRaw);
  const idNcmAtual = product.idNcm !== undefined && product.idNcm !== null ? String(product.idNcm) : null;
  const ncmValidaErp = product.ncmValidaErp !== false;

  const gtinInfo = inspectFiscalCodes(ean, "", "");
  const productTextNorm = normalizeTextForMatching(
    [descricao, descricaoComplementar, categoria, product.composicao || "", marca, fabricante].filter(Boolean).join(" "),
  );
  const tokens = extractSignificantTokens([descricao, descricaoComplementar, categoria].filter(Boolean).join(" "));

  const defects = [];
  const evidences = [];

  if (gtinInfo.barcode === "digito_valido") {
    evidences.push({
      tipo: "EAN/GTIN",
      auxiliar: true,
      valor: ean,
      nota: "Código EAN com dígito verificador GS1 válido (evidência auxiliar — não comprova isoladamente o NCM).",
    });
  }

  // Evidência auxiliar de NF-e de entrada (mv_ldcto_prod / mv_ldcto_xml)
  const xmlNcms = [];
  if (entryXmlEvidence && Array.isArray(entryXmlEvidence.ncms) && entryXmlEvidence.ncms.length > 0) {
    for (const item of entryXmlEvidence.ncms) {
      const code = normalizeNcm(item.ncm);
      if (code && !xmlNcms.some((x) => x.code === code)) {
        xmlNcms.push({
          code,
          count: item.count || 1,
          lastDocDate: item.lastDocDate || "",
          chaveNfe: item.chaveNfe || "",
          xProd: item.xProd || "",
        });
      }
    }
    evidences.push({
      tipo: "NF-e de Entrada (Fornecedor)",
      auxiliar: true,
      valor: xmlNcms.map((x) => x.code).join(", "),
      nota: "NCM informado pelo fornecedor em XML de entrada no ANSG (evidência auxiliar — não comprova definitivamente o enquadramento).",
    });
  }

  // 0. Fonte oficial indisponível -> BLOQUEADO obrigatório
  if (!catalog || !Array.isArray(catalog.entries) || catalog.entries.length === 0) {
    return {
      productId: id,
      ean,
      descricao,
      categoria,
      marca,
      fabricante,
      unidade,
      idNcmAtual,
      ncmAtual: ncmRaw,
      ncmSugerido: "",
      descricaoOficialAtual: "",
      descricaoOficialSugerido: "",
      ncmAusenteAnsg: false,
      situacao: NCM_TREATMENT_LEVELS.BLOQUEADO,
      defects: [NCM_DEFECT_CODES.FONTE_INDISPONIVEL],
      motivo: "Tabela oficial NCM (Siscomex/Classif) não está carregada ou disponível. Atualize a tabela oficial antes de prosseguir.",
      fundamentoLegal: `Fonte obrigatória indisponível (${NCM_OFFICIAL_URL})`,
      evidencias: evidences,
      alternativas: [],
      liberadoParaIbsCbs: false,
      permiteCorrecaoMassa: false,
      cstAtual: String(product.cstIbsCbs ?? "").trim(),
      cClassTribAtual: String(product.cClassTrib ?? "").trim(),
      cstSugerido: "",
      cClassTribSugerido: "",
    };
  }

  const officialByCode = catalog._byCode instanceof Map
    ? catalog._byCode
    : new Map(catalog.entries.map((e) => [e.code, e]));
  if (!(catalog._byCode instanceof Map)) {
    Object.defineProperty(catalog, "_byCode", { value: officialByCode, enumerable: false });
  }

  const officialCurrent = ncmNorm ? officialByCode.get(ncmNorm) ?? null : null;
  const currentActive = Boolean(
    officialCurrent && officialCurrent.validFrom <= referenceDate && officialCurrent.validTo >= referenceDate,
  );

  // Detectar todos os defeitos do NCM atual
  if (!ncmRaw || idNcmAtual === null) {
    if (!ncmRaw) defects.push(NCM_DEFECT_CODES.VAZIO);
  }
  if (ncmRaw && /^0+$/.test(ncmRaw.replace(/\D/g, ""))) {
    defects.push(NCM_DEFECT_CODES.ZERADO);
  } else if (ncmRaw && !ncmNorm) {
    defects.push(NCM_DEFECT_CODES.INVALIDO);
  } else if (ncmNorm && !officialCurrent) {
    defects.push(NCM_DEFECT_CODES.INEXISTENTE);
  } else if (officialCurrent && officialCurrent.validTo < referenceDate) {
    defects.push(NCM_DEFECT_CODES.EXTINTO);
  } else if (officialCurrent && officialCurrent.validFrom > referenceDate) {
    defects.push(NCM_DEFECT_CODES.VIGENCIA_FUTURA);
  }

  if (ncmRaw && !ncmValidaErp) {
    defects.push(NCM_DEFECT_CODES.INATIVO_ANSG);
  }

  const contradiction = currentActive ? detectDescriptionContradiction(ncmNorm, productTextNorm) : null;
  if (contradiction) {
    defects.push(NCM_DEFECT_CODES.INCOMPATIVEL_MERCADORIA);
  }

  // Verificar se o NCM atual está 100% válido
  if (defects.length === 0 && currentActive && officialCurrent) {
    const levels = buildHierarchySummary(officialCurrent.code, hierarchy);
    evidences.push({
      tipo: "NCM Oficial Vigente",
      auxiliar: false,
      valor: `${officialCurrent.code} — ${officialCurrent.description}`,
      nota: `Vigência ${officialCurrent.validFrom} a ${officialCurrent.validTo} · ${officialCurrent.act || catalog.act}`,
    });
    return {
      productId: id,
      ean,
      descricao,
      categoria,
      marca,
      fabricante,
      unidade,
      idNcmAtual,
      ncmAtual: ncmNorm,
      ncmSugerido: ncmNorm,
      descricaoOficialAtual: officialCurrent.description,
      descricaoOficialSugerido: officialCurrent.description,
      hierarquia: levels.map((l) => `${l.formatted}: ${l.description}`),
      ncmAusenteAnsg: false,
      situacao: NCM_TREATMENT_LEVELS.VALIDADO,
      defects: [],
      motivo: "NCM vigente na Receita Federal/Siscomex e compatível com as evidências cadastrais disponíveis.",
      fundamentoLegal: `${officialCurrent.act || catalog.act} · Tabela NCM Oficial Siscomex (${officialCurrent.validFrom} a ${officialCurrent.validTo})`,
      evidencias: evidences,
      alternativas: [],
      liberadoParaIbsCbs: true,
      permiteCorrecaoMassa: false,
      cstAtual: String(product.cstIbsCbs ?? "").trim(),
      cClassTribAtual: String(product.cClassTrib ?? "").trim(),
      cstSugerido: String(product.cstIbsCbs ?? "").trim(),
      cClassTribSugerido: String(product.cClassTrib ?? "").trim(),
    };
  }

  // Produto tem divergência de NCM -> pesquisar alternativas oficiais + regras aprovadas
  const matchKey = buildRuleMatchKey({ descricao, categoria });
  const matchedRule = (approvedRules || []).find((r) => {
    if (!r || !r.active) return false;
    if (r.validFrom && r.validFrom > referenceDate) return false;
    if (r.validTo && r.validTo < referenceDate) return false;
    const ruleOfficial = officialByCode.get(r.targetNcm);
    if (!ruleOfficial || ruleOfficial.validFrom > referenceDate || ruleOfficial.validTo < referenceDate) return false;
    if (ean && r.ean && r.ean === ean) return true;
    return Boolean(r.matchKey && r.matchKey === matchKey && descricao.length >= 4);
  });

  // 1) Se existe regra anteriormente aprovada e ainda vigente na Receita Federal -> CORRECAO_SEGURA
  if (matchedRule) {
    const ruleOfficial = officialByCode.get(matchedRule.targetNcm);
    const inAnsg = ansgNcmMap ? ansgNcmMap.has(ruleOfficial.code) : true;
    const allDefects = inAnsg ? defects : [...new Set([...defects, NCM_DEFECT_CODES.AUSENTE_ANSG])];
    evidences.push({
      tipo: "Regra de Classificação Aprovada",
      auxiliar: false,
      valor: `${ruleOfficial.code} — ${ruleOfficial.description}`,
      nota: `Aprovada por ${matchedRule.approvedBy} em ${matchedRule.approvedAt.slice(0, 10)} · Vigente na tabela oficial.`,
    });
    return {
      productId: id,
      ean,
      descricao,
      categoria,
      marca,
      fabricante,
      unidade,
      idNcmAtual,
      ncmAtual: ncmRaw,
      ncmSugerido: ruleOfficial.code,
      descricaoOficialAtual: officialCurrent?.description || "",
      descricaoOficialSugerido: ruleOfficial.description,
      hierarquia: buildHierarchySummary(ruleOfficial.code, hierarchy).map((l) => `${l.formatted}: ${l.description}`),
      ncmAusenteAnsg: !inAnsg,
      situacao: NCM_TREATMENT_LEVELS.CORRECAO_SEGURA,
      defects: allDefects,
      motivo: `Substituição fundamentada por regra de classificação previamente aprovada e vigente na Receita Federal (${ruleOfficial.code}).`,
      fundamentoLegal: `${matchedRule.legalBasis} · ${ruleOfficial.act || catalog.act}`,
      evidencias: evidences,
      alternativas: [
        {
          code: ruleOfficial.code,
          formatted: ruleOfficial.formatted,
          description: ruleOfficial.description,
          validFrom: ruleOfficial.validFrom,
          validTo: ruleOfficial.validTo,
          act: ruleOfficial.act || catalog.act,
          source: "Regra Aprovada + Tabela NCM Oficial Siscomex",
          evidenciaTipo: "regra_aprovada",
          inAnsg,
        },
      ],
      liberadoParaIbsCbs: false,
      permiteCorrecaoMassa: true,
      cstAtual: String(product.cstIbsCbs ?? "").trim(),
      cClassTribAtual: String(product.cClassTrib ?? "").trim(),
      cstSugerido: "",
      cClassTribSugerido: "",
    };
  }

  // 2) Se único defeito é o registro estar inativo no ANSG (tb_ncm.valida = 'NAO'), mas o código está vigente no Classif
  // e existe outra linha ativa para o mesmo código no ANSG -> CORRECAO_SEGURA (reapontamento seguro)
  if (
    defects.length === 1 &&
    defects[0] === NCM_DEFECT_CODES.INATIVO_ANSG &&
    currentActive &&
    officialCurrent &&
    ansgNcmMap?.has(officialCurrent.code)
  ) {
    return {
      productId: id,
      ean,
      descricao,
      categoria,
      marca,
      fabricante,
      unidade,
      idNcmAtual,
      ncmAtual: ncmNorm,
      ncmSugerido: officialCurrent.code,
      descricaoOficialAtual: officialCurrent.description,
      descricaoOficialSugerido: officialCurrent.description,
      hierarquia: buildHierarchySummary(officialCurrent.code, hierarchy).map((l) => `${l.formatted}: ${l.description}`),
      ncmAusenteAnsg: false,
      situacao: NCM_TREATMENT_LEVELS.CORRECAO_SEGURA,
      defects,
      motivo: "NCM vigente na Receita Federal, porém vinculado a registro inativo (valida='NAO') no ANSG. Existe registro ativo equivalente em tb_ncm.",
      fundamentoLegal: `${officialCurrent.act || catalog.act} · Reapontamento seguro de eq_prod.id_ncm`,
      evidencias: evidences,
      alternativas: [
        {
          code: officialCurrent.code,
          formatted: officialCurrent.formatted,
          description: officialCurrent.description,
          validFrom: officialCurrent.validFrom,
          validTo: officialCurrent.validTo,
          act: officialCurrent.act || catalog.act,
          source: "Tabela NCM Oficial Siscomex + tb_ncm ativa",
          evidenciaTipo: "reapontamento_ativo",
          inAnsg: true,
        },
      ],
      liberadoParaIbsCbs: false,
      permiteCorrecaoMassa: true,
      cstAtual: String(product.cstIbsCbs ?? "").trim(),
      cClassTribAtual: String(product.cClassTrib ?? "").trim(),
      cstSugerido: "",
      cClassTribSugerido: "",
    };
  }

  // 3) Montar alternativas oficiais a partir de XML de entrada (auxiliar) + descrição na tabela oficial
  const alternativas = [];
  const seenAlt = new Set();

  for (const xmlItem of xmlNcms) {
    const off = officialByCode.get(xmlItem.code);
    if (!off || off.validFrom > referenceDate || off.validTo < referenceDate) continue;
    if (contradiction && xmlItem.code === ncmNorm) continue;
    if (seenAlt.has(off.code)) continue;
    seenAlt.add(off.code);
    alternativas.push({
      code: off.code,
      formatted: off.formatted,
      description: off.description,
      validFrom: off.validFrom,
      validTo: off.validTo,
      act: off.act || catalog.act,
      hierarchy: buildHierarchySummary(off.code, hierarchy).map((l) => `${l.formatted}: ${l.description}`),
      source: `NF-e de Entrada (evidência auxiliar · ${xmlItem.count} doc.) + Siscomex Classif`,
      evidenciaTipo: "xml_entrada_auxiliar",
      inAnsg: ansgNcmMap ? ansgNcmMap.has(off.code) : true,
    });
  }

  if (autoResearch && tokens.length > 0) {
    const descHits = searchOfficialCandidatesByTokens(catalog, hierarchy, product, referenceDate, 6);
    for (const hit of descHits) {
      if (contradiction && hit.code === ncmNorm) continue;
      if (seenAlt.has(hit.code)) continue;
      seenAlt.add(hit.code);
      alternativas.push({
        ...hit,
        inAnsg: ansgNcmMap ? ansgNcmMap.has(hit.code) : true,
      });
    }
  }

  // Descrição insuficiente -> BLOQUEADO quando não há alternativas válidas
  if (tokens.length === 0 && alternativas.length === 0) {
    defects.push(NCM_DEFECT_CODES.DESCRICAO_INSUFICIENTE);
    return {
      productId: id,
      ean,
      descricao,
      categoria,
      marca,
      fabricante,
      unidade,
      idNcmAtual,
      ncmAtual: ncmRaw,
      ncmSugerido: "",
      descricaoOficialAtual: officialCurrent?.description || "",
      descricaoOficialSugerido: "",
      ncmAusenteAnsg: false,
      situacao: NCM_TREATMENT_LEVELS.BLOQUEADO,
      defects: [...new Set(defects)],
      motivo: "Descrição insuficiente e ausência de evidências fiscais para determinar um NCM confiável. Atualização de NCM e IBS/CBS bloqueada.",
      fundamentoLegal: "RGI 1 (SH/NESH) · Classificação exige identificação técnica da mercadoria",
      evidencias: evidences,
      alternativas: [],
      liberadoParaIbsCbs: false,
      permiteCorrecaoMassa: false,
      cstAtual: String(product.cstIbsCbs ?? "").trim(),
      cClassTribAtual: String(product.cClassTrib ?? "").trim(),
      cstSugerido: "",
      cClassTribSugerido: "",
    };
  }

  if (alternativas.length > 0) {
    const top = alternativas[0];
    const inAnsg = ansgNcmMap ? ansgNcmMap.has(top.code) : true;
    const allDefects = inAnsg ? defects : [...new Set([...defects, NCM_DEFECT_CODES.AUSENTE_ANSG])];
    const reasonParts = [];
    if (contradiction) reasonParts.push(contradiction.message);
    if (defects.includes(NCM_DEFECT_CODES.VAZIO)) reasonParts.push("NCM ausente no cadastro.");
    if (defects.includes(NCM_DEFECT_CODES.ZERADO)) reasonParts.push("NCM zerado (00000000).");
    if (defects.includes(NCM_DEFECT_CODES.INVALIDO)) reasonParts.push(`Formato inválido (${ncmRaw}).`);
    if (defects.includes(NCM_DEFECT_CODES.INEXISTENTE)) reasonParts.push(`NCM ${ncmNorm} não localizado na tabela oficial vigente.`);
    if (defects.includes(NCM_DEFECT_CODES.EXTINTO)) reasonParts.push(`NCM ${ncmNorm} revogado/extinto em ${officialCurrent.validTo}.`);
    if (defects.includes(NCM_DEFECT_CODES.VIGENCIA_FUTURA)) reasonParts.push(`NCM ${ncmNorm} possui vigência futura (${officialCurrent.validFrom}).`);
    if (!inAnsg) reasonParts.push(`NCM sugerido ${top.code} ainda não cadastrado em tb_ncm no ANSG.`);

    return {
      productId: id,
      ean,
      descricao,
      categoria,
      marca,
      fabricante,
      unidade,
      idNcmAtual,
      ncmAtual: ncmRaw,
      ncmSugerido: top.code,
      descricaoOficialAtual: officialCurrent?.description || "",
      descricaoOficialSugerido: top.description,
      hierarquia: top.hierarchy || buildHierarchySummary(top.code, hierarchy).map((l) => `${l.formatted}: ${l.description}`),
      ncmAusenteAnsg: !inAnsg,
      situacao: NCM_TREATMENT_LEVELS.REVISAO_NECESSARIA,
      defects: [...new Set(allDefects)],
      motivo: `${reasonParts.join(" ")} ${alternativas.length} alternativa(s) oficial(is) encontrada(s) para confirmação do operador.`,
      fundamentoLegal: `${top.act || catalog.act} · RGI 1 / NESH (confirmação humana obrigatória)`,
      evidencias: evidences,
      alternativas,
      liberadoParaIbsCbs: false,
      permiteCorrecaoMassa: false,
      cstAtual: String(product.cstIbsCbs ?? "").trim(),
      cClassTribAtual: String(product.cClassTrib ?? "").trim(),
      cstSugerido: "",
      cClassTribSugerido: "",
    };
  }

  // Nenhuma alternativa confiável localizada -> BLOQUEADO
  const reasonParts = [];
  if (defects.includes(NCM_DEFECT_CODES.VAZIO)) reasonParts.push("NCM ausente.");
  if (defects.includes(NCM_DEFECT_CODES.ZERADO)) reasonParts.push("NCM zerado.");
  if (defects.includes(NCM_DEFECT_CODES.INVALIDO)) reasonParts.push("Formato de NCM inválido.");
  if (defects.includes(NCM_DEFECT_CODES.INEXISTENTE)) reasonParts.push(`NCM ${ncmNorm} inexistente na tabela oficial.`);
  if (defects.includes(NCM_DEFECT_CODES.EXTINTO)) reasonParts.push(`NCM ${ncmNorm} extinto em ${officialCurrent?.validTo}.`);
  if (defects.includes(NCM_DEFECT_CODES.VIGENCIA_FUTURA)) reasonParts.push(`NCM ${ncmNorm} com vigência futura (${officialCurrent?.validFrom}).`);
  if (contradiction) reasonParts.push(contradiction.message);

  return {
    productId: id,
    ean,
    descricao,
    categoria,
    marca,
    fabricante,
    unidade,
    idNcmAtual,
    ncmAtual: ncmRaw,
    ncmSugerido: "",
    descricaoOficialAtual: officialCurrent?.description || "",
    descricaoOficialSugerido: "",
    ncmAusenteAnsg: false,
    situacao: NCM_TREATMENT_LEVELS.BLOQUEADO,
    defects: [...new Set(defects)],
    motivo: `${reasonParts.join(" ")} Não foi possível determinar uma classificação NCM confiável. Gravação de NCM e IBS/CBS bloqueada.`,
    fundamentoLegal: `${catalog.act || "Tabela NCM Oficial Classif"} · RGI 1 / NESH — classificação manual necessária`,
    evidencias: evidences,
    alternativas: [],
    liberadoParaIbsCbs: false,
    permiteCorrecaoMassa: false,
    cstAtual: String(product.cstIbsCbs ?? "").trim(),
    cClassTribAtual: String(product.cClassTrib ?? "").trim(),
    cstSugerido: "",
    cClassTribSugerido: "",
  };
}

/**
 * Extrai NCMs de evidência auxiliar a partir de XMLs de NF-e de entrada (mv_ldcto_prod / mv_ldcto_xml).
 * Opera sempre em consulta parametrizada somente leitura e falha silenciosamente se tabelas não existirem.
 */
export async function readEntryXmlNcmEvidence(tx, productIds = [], limitPerProduct = 3) {
  const result = new Map();
  if (!Array.isArray(productIds) || productIds.length === 0) return result;
  const cleanIds = [...new Set(productIds.map((id) => String(id).trim()).filter((id) => /^\d+$/.test(id)))];
  if (cleanIds.length === 0) return result;

  try {
    const rows = await tx`
      SELECT
        lp.id_prod::text AS id_prod,
        COALESCE(TRIM(lp.ean13), '') AS ean13,
        COALESCE(TRIM(lp.codigo_ref_for), '') AS codigo_ref_for,
        COALESCE(TRIM(lp.descricao_xml), '') AS descricao_xml,
        COALESCE(TO_CHAR(l.dt_emissao, 'YYYY-MM-DD'), '') AS dt_emissao,
        COALESCE(TRIM(x.chv_nfe), '') AS chv_nfe,
        x.xml_nfe
      FROM public.mv_ldcto_prod lp
      JOIN public.mv_ldcto l ON l.id_ldcto = lp.id_ldcto
      JOIN public.mv_ldcto_xml x ON x.id_ldcto = lp.id_ldcto
      WHERE lp.id_prod = ANY(${cleanIds}::bigint[])
        AND x.xml_nfe IS NOT NULL
        AND x.xml_nfe <> ''
      ORDER BY l.dt_emissao DESC NULLS LAST, lp.id_ldcto_prod DESC
      LIMIT ${Math.min(cleanIds.length * limitPerProduct, 300)}
    `;

    for (const row of rows) {
      const xml = String(row.xml_nfe || "");
      if (!xml) continue;
      // Localizar bloco <det> correspondente ao EAN, cProd ou xProd
      const detBlocks = xml.match(/<det\b[\s\S]*?<\/det>/gi) || [];
      let matchedNcm = "";
      let matchedXProd = "";

      for (const det of detBlocks) {
        const ncmMatch = det.match(/<NCM>\s*([0-9]{8})\s*<\/NCM>/i);
        if (!ncmMatch) continue;
        const ceanMatch = det.match(/<cEAN>\s*([^<]+)\s*<\/cEAN>/i);
        const cprodMatch = det.match(/<cProd>\s*([^<]+)\s*<\/cProd>/i);
        const xprodMatch = det.match(/<xProd>\s*([^<]+)\s*<\/xProd>/i);
        const cean = ceanMatch ? ceanMatch[1].trim() : "";
        const cprod = cprodMatch ? cprodMatch[1].trim() : "";
        const xprod = xprodMatch ? xprodMatch[1].trim() : "";

        const eanMatch = row.ean13 && cean && cean === row.ean13;
        const refMatch = row.codigo_ref_for && cprod && cprod === row.codigo_ref_for;
        const descMatch =
          row.descricao_xml &&
          xprod &&
          normalizeTextForMatching(xprod) === normalizeTextForMatching(row.descricao_xml);

        if (eanMatch || refMatch || descMatch) {
          matchedNcm = ncmMatch[1];
          matchedXProd = xprod;
          break;
        }
      }

      if (!matchedNcm) continue;
      const pid = String(row.id_prod);
      if (!result.has(pid)) result.set(pid, { ncms: [] });
      const entry = result.get(pid);
      const existing = entry.ncms.find((item) => item.ncm === matchedNcm);
      if (existing) {
        existing.count += 1;
      } else {
        entry.ncms.push({
          ncm: matchedNcm,
          count: 1,
          lastDocDate: row.dt_emissao || "",
          chaveNfe: row.chv_nfe || "",
          xProd: matchedXProd,
        });
      }
    }
  } catch {
    // Tabelas de entrada opcionais em schemas descartáveis — retorna vazio sem interromper análise
  }

  return result;
}

export function computeProductShareScopeHash(productId, companyIds = []) {
  const sorted = [...new Set(companyIds.map(String))].sort();
  return createHash("sha256").update(JSON.stringify({ productId: String(productId), companies: sorted })).digest("hex");
}
