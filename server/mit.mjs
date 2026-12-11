import { selectiveTaxReview } from "./fiscal-regime.mjs";
import { COMPANY_REGIMES } from "./reforma-tributaria.mjs";
import { inspectFiscalCodes, NCM_OFFICIAL_URL, searchNcm } from "../src/services/fiscal-reference.ts";
import { normalizeNcm } from "../src/services/fiscal-local-core.js";
import { formatCest, getCestSegment, matchCestForNcm, normalizeCest } from "./cest.mjs";

export const MIT_STATUSES = {
  referencia_oficial_localizada: "Referência oficial localizada",
  divergencia_identificada: "Divergência identificada",
  cadastro_incompleto: "Cadastro incompleto",
  multiplos_enquadramentos: "Múltiplos enquadramentos possíveis",
  fonte_indisponivel: "Fonte indisponível",
  revisao_especializada: "Revisão especializada necessária",
  validada_regra_aprovada: "Classificação validada por regra aprovada",
};

export function createIbsCbsEnvelope(product = {}) {
  return {
    cstIbsCbs: typeof product.cstIbsCbs === "string" ? product.cstIbsCbs.trim() : "",
    cClassTrib: typeof product.cClassTrib === "string" ? product.cClassTrib.trim() : "",
    ibsEstadual: { aliquota: null, status: "pendente_regra_aprovada" },
    ibsMunicipal: { aliquota: null, status: "pendente_regra_aprovada" },
    cbs: { aliquota: null, status: "pendente_regra_aprovada" },
    reducaoAliquota: { ibsPercentual: null, cbsPercentual: null, fundamento: null },
    aliquotaZero: null,
    imunidade: null,
    suspensao: null,
    diferimento: null,
    creditoPresumido: null,
    regimeDiferenciado: null,
    impostoSeletivo: { aplicavel: null, fundamento: null },
    aviso:
      "Estrutura preparada para a Reforma Tributária (LC 214/25). Nenhuma alíquota fictícia é calculada e nenhum tratamento é inferido apenas pelo NCM.",
  };
}

export function classifyGtin(rawGtin) {
  const value = typeof rawGtin === "string" ? rawGtin.trim() : "";
  const { barcode } = inspectFiscalCodes(value, "", "");
  const length = value.length;
  const type =
    barcode === "digito_valido"
      ? length === 8
        ? "EAN-8"
        : length === 12
          ? "GTIN-12"
          : length === 13
            ? "EAN-13"
            : "GTIN-14"
      : null;
  return {
    raw: value,
    status: barcode,
    type,
    validCheckDigit: barcode === "digito_valido",
    identityConfirmed: false,
    note:
      barcode === "digito_valido"
        ? `${type} com dígito verificador válido. O EAN identifica o item comercial, mas não determina isoladamente a tributação.`
        : barcode === "ausente"
          ? "Código de barras não informado no cadastro."
          : barcode === "digito_invalido"
            ? "Dígito verificador GS1 inválido."
            : "Formato inválido (esperado 8, 12, 13 ou 14 dígitos numéricos).",
  };
}

function isDateWithinValidity(referenceDate, validFrom, validTo) {
  if (!referenceDate || !validFrom || !validTo) return true;
  return referenceDate >= validFrom && referenceDate <= validTo;
}

export function analyzeProductWithMit({
  product,
  ncmCatalog = null,
  ncmHierarchy = null,
  ncmSnapshot = null,
  cestLocalCatalog = null,
  ansgCestRows = [],
  companyProfile = null,
  referenceDate = new Date().toISOString().slice(0, 10),
  approvedRule = null,
}) {
  const id = String(product.id ?? "").trim();
  const descricao = String(product.descricao ?? product.description ?? "").trim();
  const eanRaw = String(product.ean ?? product.gtin ?? "").trim();
  const ncmRaw = String(product.ncm ?? "").trim();
  const cestRaw = String(product.cest ?? "").trim();
  const cstRaw = String(product.cst ?? "").trim();
  const csosnRaw = String(product.csosn ?? "").trim();
  const cstIbsCbsRaw = String(product.cstIbsCbs ?? "").trim();
  const cClassTribRaw = String(product.cClassTrib ?? "").trim();
  const marca = String(product.marca ?? "").trim();
  const fabricante = String(product.fabricante ?? "").trim();
  const unidade = String(product.unidade ?? "").trim();

  const gtinInfo = classifyGtin(eanRaw);
  const ncmNormalized = normalizeNcm(ncmRaw);
  const cestNormalized = normalizeCest(cestRaw);
  const rtcCodes = inspectFiscalCodes(eanRaw, cstIbsCbsRaw, cClassTribRaw);

  const ncmByCode = ncmCatalog ? new Map(ncmCatalog.entries.map((e) => [e.code, e])) : null;
  const officialNcm = ncmNormalized && ncmByCode ? ncmByCode.get(ncmNormalized) ?? null : null;

  const hierarchyLevels = [];
  if (ncmNormalized && ncmHierarchy) {
    for (const prefix of [
      ncmNormalized.slice(0, 2),
      ncmNormalized.slice(0, 4),
      ncmNormalized.slice(0, 5),
      ncmNormalized.slice(0, 6),
      ncmNormalized,
    ]) {
      const node = ncmHierarchy.get(prefix);
      if (node && !hierarchyLevels.some((l) => l.code === node.code)) {
        hierarchyLevels.push(node);
      }
    }
  }

  // Sugestões de NCM por descrição (apenas evidência auxiliar, nunca substituição automática)
  const descriptionCandidates =
    !officialNcm && ncmCatalog && descricao.length >= 4
      ? searchNcm(ncmCatalog, descricao.split(/\s+/).slice(0, 2).join(" "), 5)
      : [];

  const cestMatch = matchCestForNcm(ncmNormalized || ncmRaw, cestLocalCatalog, ansgCestRows);
  const cestSegment = cestNormalized ? getCestSegment(cestNormalized) : null;

  const comparativo = [];
  const evidencias = [];
  let hasDivergence = false;
  let hasIncomplete = false;
  let hasMultiple = false;
  let sourceUnavailable = false;

  // 1. NCM
  if (!ncmRaw) {
    hasIncomplete = true;
    comparativo.push({
      campo: "NCM",
      atualAnsg: "Não informado",
      encontrado: descriptionCandidates.length ? `${descriptionCandidates.length} candidato(s) por descrição` : "—",
      divergencia: "NCM ausente no cadastro do ERP.",
      fundamentoLegal: "Tipificação NCM obrigatória na NF-e/NFC-e",
      fonteOficial: "Receita Federal / Siscomex Classif",
      vigencia: referenceDate,
      situacaoValidacao: "cadastro_incompleto",
    });
  } else if (!ncmNormalized) {
    hasDivergence = true;
    comparativo.push({
      campo: "NCM",
      atualAnsg: ncmRaw,
      encontrado: "Esperado 8 dígitos numéricos",
      divergencia: `Formato de NCM inválido (${ncmRaw}).`,
      fundamentoLegal: "Estrutura NCM de 8 dígitos",
      fonteOficial: "Receita Federal / Siscomex Classif",
      vigencia: referenceDate,
      situacaoValidacao: "divergencia_identificada",
    });
  } else if (!ncmCatalog) {
    sourceUnavailable = true;
    comparativo.push({
      campo: "NCM",
      atualAnsg: ncmNormalized,
      encontrado: "Base NCM oficial local não carregada",
      divergencia: "Não foi possível confrontar o NCM pois a tabela oficial não está disponível.",
      fundamentoLegal: "—",
      fonteOficial: NCM_OFFICIAL_URL,
      vigencia: "—",
      situacaoValidacao: "fonte_indisponivel",
    });
  } else if (!officialNcm) {
    hasDivergence = true;
    comparativo.push({
      campo: "NCM",
      atualAnsg: ncmNormalized,
      encontrado: "Não consta na tabela oficial vigente",
      divergencia: "Código NCM não localizado na tabela vigente do Classif (ausência não comprova revogação automática; verificar ato legal).",
      fundamentoLegal: ncmCatalog.act,
      fonteOficial: "Receita Federal / Siscomex Classif",
      vigencia: ncmCatalog.published,
      situacaoValidacao: "divergencia_identificada",
    });
  } else {
    const validOnDate = isDateWithinValidity(referenceDate, officialNcm.validFrom, officialNcm.validTo);
    if (!validOnDate) hasDivergence = true;
    evidencias.push({
      tipo: "NCM Oficial",
      codigo: officialNcm.code,
      descricao: officialNcm.description,
      fonte: "Receita Federal / Siscomex Classif",
      ato: officialNcm.act,
      vigencia: `${officialNcm.validFrom} a ${officialNcm.validTo}`,
    });
    comparativo.push({
      campo: "NCM",
      atualAnsg: ncmNormalized,
      encontrado: `${officialNcm.code} — ${officialNcm.description}`,
      divergencia: validOnDate
        ? "Sem divergência estrutural; enquadramento legal depende de revisão técnica da mercadoria."
        : `NCM fora da vigência na data de referência ${referenceDate}.`,
      fundamentoLegal: officialNcm.act,
      fonteOficial: "Receita Federal / Siscomex Classif",
      vigencia: `${officialNcm.validFrom} a ${officialNcm.validTo}`,
      situacaoValidacao: validOnDate ? "referencia_oficial_localizada" : "divergencia_identificada",
    });
  }

  // 2. EAN / GTIN
  if (gtinInfo.status === "formato_invalido" || gtinInfo.status === "digito_invalido") {
    hasDivergence = true;
  } else if (gtinInfo.status === "ausente") {
    hasIncomplete = true;
  }
  comparativo.push({
    campo: "EAN / GTIN",
    atualAnsg: eanRaw || "Não informado",
    encontrado: gtinInfo.validCheckDigit ? `${gtinInfo.type} (dígito válido)` : gtinInfo.note,
    divergencia:
      gtinInfo.status === "formato_invalido" || gtinInfo.status === "digito_invalido"
        ? gtinInfo.note
        : gtinInfo.status === "ausente"
          ? "EAN não informado (verificar obrigatoriedade/dispensa)."
          : "Estrutura válida; identidade comercial não verificada em CCG/GS1 (requer credenciamento).",
    fundamentoLegal: "Padrão GS1 / NT GTIN (SEFAZ)",
    fonteOficial: "Validação estrutural GS1 local (CCG requer certificado ICP-Brasil)",
    vigencia: referenceDate,
    situacaoValidacao:
      gtinInfo.status === "formato_invalido" || gtinInfo.status === "digito_invalido"
        ? "divergencia_identificada"
        : gtinInfo.status === "ausente"
          ? "cadastro_incompleto"
          : "revisao_especializada",
  });

  // 3. CEST
  if (cestRaw && !cestNormalized) {
    hasDivergence = true;
    comparativo.push({
      campo: "CEST",
      atualAnsg: cestRaw,
      encontrado: "Esperado 7 dígitos numéricos",
      divergencia: `CEST com formato inválido (${cestRaw}).`,
      fundamentoLegal: "Convênio ICMS 142/2018 (CONFAZ)",
      fonteOficial: "CONFAZ / Validação estrutural",
      vigencia: referenceDate,
      situacaoValidacao: "divergencia_identificada",
    });
  } else if (cestMatch.multipleMatches) {
    hasMultiple = true;
    comparativo.push({
      campo: "CEST",
      atualAnsg: cestNormalized ? formatCest(cestNormalized) : "Não informado",
      encontrado: `${cestMatch.candidates.length} CEST(s) possíveis para o NCM`,
      divergencia: "Múltiplos enquadramentos CEST encontrados; necessário avaliar descrição legal, segmento e UF.",
      fundamentoLegal: "Convênio ICMS 142/2018 (CONFAZ)",
      fonteOficial: "CONFAZ / Base local + ANSG",
      vigencia: referenceDate,
      situacaoValidacao: "multiplos_enquadramentos",
    });
  } else if (cestNormalized) {
    const mismatchWithCandidates =
      cestMatch.candidates.length === 1 && cestMatch.candidates[0].cest !== cestNormalized;
    if (mismatchWithCandidates) hasDivergence = true;
    comparativo.push({
      campo: "CEST",
      atualAnsg: `${formatCest(cestNormalized)}${cestSegment ? ` (${cestSegment.code} - ${cestSegment.name})` : ""}`,
      encontrado: cestMatch.candidates[0]
        ? `${cestMatch.candidates[0].formatted} — ${cestMatch.candidates[0].description}`
        : "Formato válido (sem cruzamento CONFAZ local completo)",
      divergencia: mismatchWithCandidates
        ? `CEST atual (${cestNormalized}) difere do candidato encontrado (${cestMatch.candidates[0].cest}).`
        : "A existência de CEST não presume substituição tributária; confirmar legislação estadual.",
      fundamentoLegal: "Convênio ICMS 142/2018 (CONFAZ)",
      fonteOficial: cestMatch.candidates[0]?.source || "CONFAZ — Segmentos oficiais",
      vigencia: referenceDate,
      situacaoValidacao: mismatchWithCandidates ? "divergencia_identificada" : "revisao_especializada",
    });
  } else if (cestMatch.candidates.length === 1) {
    hasIncomplete = true;
    comparativo.push({
      campo: "CEST",
      atualAnsg: "Não informado",
      encontrado: `${cestMatch.candidates[0].formatted} — ${cestMatch.candidates[0].description}`,
      divergencia: "Possível CEST localizado para o NCM, mas ausente no cadastro; confirmar aplicabilidade de ST na UF.",
      fundamentoLegal: cestMatch.candidates[0].act,
      fonteOficial: cestMatch.candidates[0].source,
      vigencia: referenceDate,
      situacaoValidacao: "revisao_especializada",
    });
  } else {
    comparativo.push({
      campo: "CEST",
      atualAnsg: "Não informado",
      encontrado: "Aplicabilidade não verificada",
      divergencia: "Ausência de CEST não equivale a dispensa automática; depende de segmento e norma estadual.",
      fundamentoLegal: "Convênio ICMS 142/2018 (CONFAZ)",
      fonteOficial: "CONFAZ",
      vigencia: referenceDate,
      situacaoValidacao: "revisao_especializada",
    });
  }

  const fiscalRegime = companyProfile?.fiscalContext?.regime;
  const fiscalRegimeInfo = COMPANY_REGIMES[fiscalRegime];
  const isReview = selectiveTaxReview(referenceDate, ncmRaw);
  comparativo.push({
    campo: "Regime da empresa / IBS e CBS",
    atualAnsg: companyProfile?.regimeTributario?.descricao || "Não confirmado",
    encontrado: fiscalRegimeInfo?.nome || "Confirmar regime e vigência em Configurações",
    divergencia: fiscalRegimeInfo?.observacao || "Não assumir Lucro Real nem opção híbrida sem confirmação.",
    fundamentoLegal: "LC 214/2025, art. 41; Res. CGSN 196/2026",
    fonteOficial: "Planalto / Receita Federal",
    vigencia: referenceDate,
    situacaoValidacao: "revisao_especializada",
  });
  comparativo.push({
    campo: "Imposto Seletivo (IS)",
    atualAnsg: "Campos do IS ainda não mapeados para gravação",
    encontrado: isReview.status === "fora_da_vigencia" ? "Não vigente" : isReview.status === "candidato_anexo_xvii" ? `NCM candidato: ${isReview.categoria}` : isReview.status === "ncm_pendente" ? "NCM pendente" : "NCM não listado no Anexo XVII",
    divergencia: "Confirmar operação, exceções e sujeito passivo; não inferir alíquota nem incidência apenas pelo NCM.",
    fundamentoLegal: isReview.fundamento,
    fonteOficial: "Planalto / Senado Federal",
    vigencia: referenceDate,
    situacaoValidacao: "revisao_especializada",
  });

  // 4. CST / CSOSN e IBS/CBS (cClassTrib)
  if (rtcCodes.rtc === "incompleto_ou_invalido" || rtcCodes.rtc === "prefixo_incompativel") {
    hasDivergence = true;
  }
  comparativo.push({
    campo: "IBS / CBS (CST e cClassTrib)",
    atualAnsg:
      cstIbsCbsRaw || cClassTribRaw
        ? `CST ${cstIbsCbsRaw || "—"} / cClassTrib ${cClassTribRaw || "—"}`
        : "Não informado",
    encontrado:
      rtcCodes.rtc === "prefixo_compativel"
        ? "Prefixo compatível (enquadramento LC 214/25 pendente de regra aprovada)"
        : rtcCodes.rtc === "ausente"
          ? "Pendente de enquadramento"
          : "Incompatível ou incompleto (CST 3 dígitos / cClassTrib 6 dígitos)",
    divergencia:
      rtcCodes.rtc === "incompleto_ou_invalido" || rtcCodes.rtc === "prefixo_incompativel"
        ? "CST IBS/CBS e prefixo de cClassTrib inconsistentes."
        : "Alíquotas e benefícios IBS/CBS não são inferidos apenas pelo NCM.",
    fundamentoLegal: "LC 214/2025 · Portal NF-e (IT 2025.002)",
    fonteOficial: "Portal Nacional NF-e / Planalto",
    vigencia: referenceDate,
    situacaoValidacao:
      rtcCodes.rtc === "incompleto_ou_invalido" || rtcCodes.rtc === "prefixo_incompativel"
        ? "divergencia_identificada"
        : "revisao_especializada",
  });

  if (cstRaw || csosnRaw) {
    comparativo.push({
      campo: "CST / CSOSN (ICMS)",
      atualAnsg: [cstRaw && `CST ${cstRaw}`, csosnRaw && `CSOSN ${csosnRaw}`].filter(Boolean).join(" · "),
      encontrado: "Depende de UF, regime tributário e natureza da operação",
      divergencia: "Conferência de regra estadual prevista na etapa de motor normativo.",
      fundamentoLegal: "Convênio s/nº de 1970 / Ajuste SINIEF",
      fonteOficial: "CONFAZ / SEFAZ Estaduais",
      vigencia: referenceDate,
      situacaoValidacao: "revisao_especializada",
    });
  }

  // Classificação consolidada (nunca declara produto "correto" apenas por constar em tabela)
  let classificacao;
  if (approvedRule && !hasDivergence && !hasIncomplete && !hasMultiple && !sourceUnavailable) {
    classificacao = "validada_regra_aprovada";
  } else if (sourceUnavailable) {
    classificacao = "fonte_indisponivel";
  } else if (hasDivergence) {
    classificacao = "divergencia_identificada";
  } else if (hasMultiple) {
    classificacao = "multiplos_enquadramentos";
  } else if (hasIncomplete) {
    classificacao = "cadastro_incompleto";
  } else if (officialNcm) {
    classificacao = "referencia_oficial_localizada";
  } else {
    classificacao = "revisao_especializada";
  }

  return {
    produto: {
      id,
      descricao,
      ean: eanRaw,
      marca,
      fabricante,
      unidade,
      ncmAtual: ncmRaw,
      cestAtual: cestRaw,
      cstAtual: cstRaw,
      csosnAtual: csosnRaw,
      cstIbsCbsAtual: cstIbsCbsRaw,
      cClassTribAtual: cClassTribRaw,
    },
    referenceDate,
    classificacao,
    classificacaoLabel: MIT_STATUSES[classificacao],
    ncmOficial: officialNcm,
    ncmHierarchy: hierarchyLevels,
    ncmCandidatesByDescription: descriptionCandidates,
    ncmSnapshot: ncmSnapshot
      ? { sha256: ncmSnapshot.sha256, checkedAt: ncmSnapshot.checkedAt, count: ncmSnapshot.count }
      : null,
    gtin: gtinInfo,
    cest: cestMatch,
    ibsCbs: { ...createIbsCbsEnvelope({ cstIbsCbs: cstIbsCbsRaw, cClassTrib: cClassTribRaw }), impostoSeletivo: isReview },
    comparativo,
    evidencias,
    contextoEmpresa: companyProfile
      ? {
          cnpj: companyProfile.cnpjFormatado || companyProfile.cnpj || "",
          razaoSocial: companyProfile.razaoSocial || companyProfile.nomeFantasia || "",
          uf: companyProfile.uf || "",
          municipio: companyProfile.municipio || "",
          regimeTributario: fiscalRegimeInfo?.nome || companyProfile.regimeTributario?.descricao || "",
          cnaePrincipal: companyProfile.cnaePrincipal
            ? {
                codigo: companyProfile.cnaePrincipal.codigoFormatado || companyProfile.cnaePrincipal.codigo,
                descricao: companyProfile.cnaePrincipal.descricaoOficialIbge || companyProfile.cnaePrincipal.descricao,
              }
            : null,
          cnaesSecundariosCount: Array.isArray(companyProfile.cnaesSecundarios) ? companyProfile.cnaesSecundarios.length : 0,
          aviso: "Contexto de CNPJ, CNAE, UF e regime tributário integrado ao MIT. O enquadramento final depende ainda da operação, destinatário e legislação estadual/federal vigente.",
        }
      : null,
    autorizaEscritaAnsg: false,
    avisoConformidade:
      "A presença de códigos nas tabelas oficiais não comprova conformidade fiscal definitiva. A classificação tributária requer avaliação técnica de descrição, operação, UF e regime.",
  };
}
