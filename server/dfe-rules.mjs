import postgres from "postgres";

import { normalizePositiveBigIntId } from "./ids.mjs";

/**
 * Catálogo oficial das 13 Regras DF-e cadastradas no ERP Nereus (public.fs_regra_dfe),
 * incluindo as Notas Técnicas da Reforma Tributária (NT 2025.002-RTC e NT 2026.008 v1.01/v1.02).
 */
export const DFE_RULES_CATALOG = [
  {
    id: 1,
    codigo: "REGRA_DFE_01",
    descricao: "INFORMAR CODIGO DE BENEFICIO FISCAL NA NFE E NFCE",
    legislacao: "NT_2019.001",
    modelo: "55/65",
    categoria: "icms_beneficio",
    escopo: "emissao_xml",
    resumo:
      "Exige o preenchimento da tag <cBenef> nos itens com CST de ICMS sujeitos a benefício fiscal (20, 30, 40, 41, 50, 51, 70) nas UFs que aderiram à tabela cBenef.",
  },
  {
    id: 2,
    codigo: "REGRA_DFE_02",
    descricao: "EXCLUSAO DO ICMS DA BASE DE CALCULO DOS CREDITOS PIS E COFINS",
    legislacao: "MEDIDA PROVISORIA N. 1.159/2023",
    modelo: "55",
    categoria: "pis_cofins",
    escopo: "escrituracao_xml",
    resumo:
      "Determina que o ICMS incidente na operação de aquisição (vICMS) deve ser excluído da base de cálculo dos créditos de PIS e COFINS (Lei 14.592/2023 / MP 1.159/2023).",
  },
  {
    id: 3,
    codigo: "REGRA_DFE_03",
    descricao: "TRIBUTACAO MONOFASICA SOBRE COMBUSTIVEIS",
    legislacao: "LEI COMPLEMENTAR Nº 192/2022 - NT_2023.001",
    modelo: "55/65",
    categoria: "combustiveis_icms",
    escopo: "emissao_xml",
    resumo:
      "Aplica tributação monofásica ad rem de ICMS sobre combustíveis (CST 02, 15, 53 e 61 com qBCMono/adRemICMS) conforme LC 192/2022 e NT 2023.001.",
  },
  {
    id: 4,
    codigo: "REGRA_DFE_04",
    descricao: "EMISSÃO OBRIGATÓRIA DE NF-E MODELO 55 NAS OPERAÇÕES DESTINADAS A CNPJ",
    legislacao: "AJUSTE SINIEF 11/25",
    modelo: "55/65",
    categoria: "emissao_dfe",
    escopo: "emissao_xml",
    resumo:
      "Veda a emissão de NFC-e (modelo 65) quando o destinatário for identificado por CNPJ; exige emissão de NF-e modelo 55.",
  },
  {
    id: 5,
    codigo: "REGRA_DFE_05",
    descricao: "REFORMA TRIBUTÁRIA DO CONSUMO – ADEQUAÇÕES NF-E / NFC-E",
    legislacao: "NOTA TÉCNICA 2025.002-RTC",
    modelo: "55/65",
    categoria: "reforma_tributaria",
    escopo: "cadastro_calculo_xml",
    resumo:
      "Institui os grupos XML de IBS e CBS (<IBSCBS>, CST, cClassTrib, vBC, gIBSUF, gIBSMun, gCBS e totalizador <IBSCBSTot>) na NF-e e NFC-e.",
  },
  {
    id: 6,
    codigo: "REGRA_DFE_06",
    descricao: "VEDADA A EMISSÃO DE NF-E QUE FAÇA REFERÊNCIA A UMA NFC-E",
    legislacao: "AJUSTE SINIEF 32/25",
    modelo: "55/65",
    categoria: "emissao_dfe",
    escopo: "emissao_xml",
    resumo:
      "Impede que uma NF-e (modelo 55) informe em <NFref>/<refNFe> chave de acesso de uma NFC-e (modelo 65 — posições 21–22 da chave = '65').",
  },
  {
    id: 7,
    codigo: "REGRA_DFE_07",
    descricao: "VEDADA A EMISSÃO DE NFC-E PRESENCIAL COM PAGAMENTO POS SEM INFORMAÇÃO DE INTEGRAÇÃO",
    legislacao: "INSTRUÇÃO NORMATIVA GSE Nº 1608 DE 04/09/2025",
    modelo: "55/65",
    categoria: "pdv_tef",
    escopo: "emissao_xml",
    resumo:
      "Em NFC-e presencial (indPres=1) paga com cartão/meio eletrônico (tPag 03, 04 ou 17), exige grupo <card> com <tpIntegra>1</tpIntegra> e dados de integração (CNPJ credenciadora/cAut).",
  },
  {
    id: 8,
    codigo: "REGRA_DFE_08",
    descricao: "REFERENCIAMENTO ITEM A ITEM NA DEVOLUCAO",
    legislacao: "NT 2025.002 - REGRA DE VALIDACAO VC02-14",
    modelo: "55",
    categoria: "emissao_dfe",
    escopo: "emissao_xml",
    resumo:
      "Em NF-e de devolução (finNFe=4), exige o referenciamento item a item (tag de item referenciado <DFeReferenciado>/<nItem> ou <nItemRef>) vinculado ao documento fiscal de origem.",
  },
  {
    id: 9,
    codigo: "REGRA_DFE_09",
    descricao: "REFORMULACAO DA TRIBUTACAO MONOFASICA DE COMBUSTIVEIS",
    legislacao: "NOTA TECNICA 2025.002-RTC - VERSAO 1.50",
    modelo: "55/65",
    categoria: "reforma_tributaria",
    escopo: "cadastro_calculo_xml",
    resumo:
      "Atualiza o grupo <gIBSCBSMono> (CST 620, qBCMono, adRemIBS, adRemCBS, vIBSMono, vCBSMono) para combustíveis sujeitos à monofasia da Reforma Tributária (LC 214/2025, arts. 172–180).",
  },
  {
    id: 11,
    codigo: "REGRA_DFE_11",
    descricao: "REFORMA TRIBUTARIA - SOMA DA CBS NO TOTAL DA VENDA (POR FORA)",
    legislacao: "LC 214/2025 ART. 12; NOTA TECNICA 2026.008 - VERSAO 1.01",
    modelo: "55/65",
    categoria: "nt_2026_008",
    escopo: "calculo_xml",
    resumo:
      "A CBS incide 'por fora' (LC 214/2025, art. 12) e, a partir da vigência da NT 2026.008 v1.01, soma-se ao valor total da venda/documento (<vNFTot>).",
  },
  {
    id: 12,
    codigo: "REGRA_DFE_12",
    descricao: "REFORMA TRIBUTARIA - SOMA DO IBS UF NO TOTAL DA VENDA (POR FORA)",
    legislacao: "LC 214/2025 ART. 12; NOTA TECNICA 2026.008 - VERSAO 1.01",
    modelo: "55/65",
    categoria: "nt_2026_008",
    escopo: "calculo_xml",
    resumo:
      "O IBS Estadual (UF) incide 'por fora' (LC 214/2025, art. 12) e, a partir da vigência da NT 2026.008 v1.01, soma-se ao valor total da venda/documento (<vNFTot>).",
  },
  {
    id: 13,
    codigo: "REGRA_DFE_13",
    descricao: "REFORMA TRIBUTARIA - SOMA DO IBS MUNICIPIO NO TOTAL DA VENDA (POR FORA)",
    legislacao: "LC 214/2025 ART. 12; NOTA TECNICA 2026.008 - VERSAO 1.01",
    modelo: "55/65",
    categoria: "nt_2026_008",
    escopo: "calculo_xml",
    resumo:
      "O IBS Municipal incide 'por fora' (LC 214/2025, art. 12) e, a partir da vigência da NT 2026.008 v1.01, soma-se ao valor total da venda/documento (<vNFTot>).",
  },
  {
    id: 14,
    codigo: "REGRA_DFE_14",
    descricao: "REFORMA TRIBUTARIA - VALOR LIQUIDO SEM TRIBUTOS (VUNCOMLIQ/VPRODLIQ/VPRODLIQTOT)",
    legislacao: "NOTA TECNICA 2026.008 - VERSAO 1.02",
    modelo: "55/65",
    categoria: "nt_2026_008",
    escopo: "calculo_xml",
    resumo:
      "Institui a informação do valor líquido sem tributos por item (<vUnComLiq> e <vProdLiq>) e no total da nota (<vProdLiqTot>), excluindo tributos incidentes por dentro.",
  },
];

const CATALOG_BY_ID = new Map(DFE_RULES_CATALOG.map((r) => [r.id, r]));

function connectReadOnly(connParams) {
  return postgres({
    host: connParams.host,
    port: Number(connParams.port) || 5432,
    database: connParams.database,
    username: connParams.user,
    password: connParams.password,
    ssl:
      connParams.sslMode === "require"
        ? { rejectUnauthorized: true }
        : connParams.sslMode === "prefer"
          ? "prefer"
          : false,
    max: 1,
    prepare: false,
    connect_timeout: 8,
    idle_timeout: 8,
    connection: {
      statement_timeout: 15_000,
      lock_timeout: 3000,
      application_name: "WDTECH_DFE_RULES_RO",
    },
  });
}

function roundDecimal(value, decimals = 2) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  const factor = 10 ** decimals;
  return Math.round((num + Number.EPSILON) * factor) / factor;
}

function toSafeNumber(value, fallback = 0) {
  if (value === null || value === undefined || value === "") return fallback;
  const n = Number(String(value).replace(",", "."));
  return Number.isFinite(n) ? n : fallback;
}

function formatDateIso(dateStr) {
  if (typeof dateStr === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  return new Date().toISOString().slice(0, 10);
}

/**
 * Classifica o status de vigência de uma regra DF-e para a data de referência.
 */
export function evaluateRuleVigency(ruleRow, referenceDate = new Date().toISOString().slice(0, 10)) {
  const ref = formatDateIso(referenceDate);
  const ativo = String(ruleRow?.ativo || "").trim().toUpperCase() === "SIM";
  const dtInicio = ruleRow?.dt_inicio ? String(ruleRow.dt_inicio).slice(0, 10) : null;
  const dtFinal = ruleRow?.dt_final ? String(ruleRow.dt_final).slice(0, 10) : null;

  if (!ativo) {
    return {
      status: "inativa_uf",
      label: "Inativa na UF",
      vigenteNaData: false,
      ativo: false,
      dtInicio,
      dtFinal,
    };
  }
  if (dtInicio && ref < dtInicio) {
    return {
      status: "vigencia_futura",
      label: `Vigência futura (${dtInicio})`,
      vigenteNaData: false,
      ativo: true,
      dtInicio,
      dtFinal,
    };
  }
  if (dtFinal && ref > dtFinal) {
    return {
      status: "expirada",
      label: `Expirada (${dtFinal})`,
      vigenteNaData: false,
      ativo: true,
      dtInicio,
      dtFinal,
    };
  }
  return {
    status: "vigente_ativa",
    label: "Ativa e vigente",
    vigenteNaData: true,
    ativo: true,
    dtInicio,
    dtFinal,
  };
}

export function buildEffectiveDfeContext(rules = []) {
  const byId = new Map(rules.map((r) => [Number(r.id), r]));
  const isActive = (id) => Boolean(byId.get(id)?.vigenteNaData);
  return {
    exigeCBenef: isActive(1),
    excluiIcmsPisCofins: isActive(2),
    monofasiaCombustiveisIcms: isActive(3),
    obrigaNfe55Cnpj: isActive(4),
    reformaTributariaRtc: isActive(5),
    vedaNfeRefNfce: isActive(6),
    vedaNfcePosSemIntegracao: isActive(7),
    exigeRefDevolucaoItem: isActive(8),
    monofasiaCombustiveisV150: isActive(9),
    sumCbsPorFora: isActive(11),
    sumIbsUfPorFora: isActive(12),
    sumIbsMunPorFora: isActive(13),
    exigeValorLiquidoSemTributos: isActive(14),
  };
}

/**
 * Consulta em modo estritamente SOMENTE LEITURA as tabelas fs_regra_dfe,
 * fs_regra_dfe_emp e fs_regra_dfe_uf do PostgreSQL ANSG.
 */
export async function inspectAnsgDfeRules(
  connParams,
  companyId,
  { referenceDate = new Date().toISOString().slice(0, 10) } = {},
) {
  const refDate = formatDateIso(referenceDate);
  const empId = Number(normalizePositiveBigIntId(companyId, "Identificador da empresa"));
  const sql = connectReadOnly(connParams);
  try {
    return await sql.begin(async (tx) => {
      await tx`SET TRANSACTION READ ONLY`;

      const [emp] = await tx`
        SELECT e.id_emp::text AS id_emp,
               COALESCE(TRIM(e.razao), '') AS razao,
               COALESCE(TRIM(e.fantasia), '') AS fantasia,
               COALESCE(TRIM(e.cnpj), '') AS cnpj,
               e.crt,
               m.id_uf::text AS id_uf,
               COALESCE(TRIM(u.uf), '') AS uf
        FROM public.cg_emp e
        LEFT JOIN public.tb_municipio m ON m.id_municipio = e.id_municipio
        LEFT JOIN public.tb_uf u ON u.id_uf = m.id_uf
        WHERE e.id_emp = ${empId}
        LIMIT 1
      `;
      if (!emp) {
        throw new Error(`Empresa ${empId} não localizada em public.cg_emp.`);
      }

      const [hasTable] = await tx`
        SELECT EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'fs_regra_dfe'
        ) AS exists_flag
      `;

      if (!hasTable?.exists_flag) {
        const fallbackRules = DFE_RULES_CATALOG.map((cat) => ({
          ...cat,
          vinculadaEmpresa: false,
          ativo: false,
          dtInicio: null,
          dtFinal: null,
          status: "inativa_uf",
          statusLabel: "Tabela fs_regra_dfe ausente no ANSG",
          vigenteNaData: false,
          atendidaWdtech: true,
        }));
        return {
          source: "catalog_fallback",
          referenceDate: refDate,
          company: emp,
          summary: {
            total: fallbackRules.length,
            vigentesAtivas: 0,
            vigenciaFutura: 0,
            inativasUf: fallbackRules.length,
            atendidasWdtech: fallbackRules.length,
          },
          effectiveContext: buildEffectiveDfeContext(fallbackRules),
          rules: fallbackRules,
        };
      }

      const idUfNum = emp.id_uf ? Number(emp.id_uf) : null;
      const rows = idUfNum
        ? await tx`
            SELECT r.id_regra_dfe::int AS id,
                   COALESCE(TRIM(r.descricao), '') AS descricao,
                   COALESCE(TRIM(r.legislacao), '') AS legislacao,
                   COALESCE(TRIM(r.modelo), '') AS modelo,
                   COALESCE(UPPER(TRIM(ru.ativo)), 'NAO') AS ativo,
                   ru.dt_inicio::text AS dt_inicio,
                   ru.dt_final::text AS dt_final,
                   (re.id_regra_dfe_emp IS NOT NULL) AS vinculada_emp
            FROM public.fs_regra_dfe r
            LEFT JOIN public.fs_regra_dfe_uf ru
              ON ru.id_regra_dfe = r.id_regra_dfe AND ru.id_uf = ${idUfNum}
            LEFT JOIN public.fs_regra_dfe_emp re
              ON re.id_regra_dfe = r.id_regra_dfe AND re.id_emp = ${empId}
            ORDER BY r.id_regra_dfe ASC
          `
        : await tx`
            SELECT r.id_regra_dfe::int AS id,
                   COALESCE(TRIM(r.descricao), '') AS descricao,
                   COALESCE(TRIM(r.legislacao), '') AS legislacao,
                   COALESCE(TRIM(r.modelo), '') AS modelo,
                   'NAO' AS ativo,
                   NULL::text AS dt_inicio,
                   NULL::text AS dt_final,
                   (re.id_regra_dfe_emp IS NOT NULL) AS vinculada_emp
            FROM public.fs_regra_dfe r
            LEFT JOIN public.fs_regra_dfe_emp re
              ON re.id_regra_dfe = r.id_regra_dfe AND re.id_emp = ${empId}
            ORDER BY r.id_regra_dfe ASC
          `;

      const rules = rows.map((row) => {
        const meta = CATALOG_BY_ID.get(Number(row.id));
        const vig = evaluateRuleVigency(row, refDate);
        return {
          id: Number(row.id),
          codigo: meta?.codigo || `REGRA_DFE_${String(row.id).padStart(2, "0")}`,
          descricao: row.descricao || meta?.descricao || "",
          legislacao: row.legislacao || meta?.legislacao || "",
          modelo: row.modelo || meta?.modelo || "55/65",
          categoria: meta?.categoria || "outros",
          escopo: meta?.escopo || "emissao_xml",
          resumo: meta?.resumo || "",
          vinculadaEmpresa: Boolean(row.vinculada_emp),
          ativo: vig.ativo,
          dtInicio: vig.dtInicio,
          dtFinal: vig.dtFinal,
          status: vig.status,
          statusLabel: vig.label,
          vigenteNaData: vig.vigenteNaData,
          atendidaWdtech: Boolean(meta),
        };
      });

      const vigentesAtivas = rules.filter((r) => r.status === "vigente_ativa").length;
      const vigenciaFutura = rules.filter((r) => r.status === "vigencia_futura").length;
      const inativasUf = rules.filter((r) => r.status === "inativa_uf" || r.status === "expirada").length;

      return {
        source: "ansg",
        referenceDate: refDate,
        company: {
          id: emp.id_emp,
          razao: emp.razao,
          fantasia: emp.fantasia,
          cnpj: emp.cnpj,
          crt: emp.crt === null || emp.crt === undefined ? null : Number(emp.crt),
          uf: emp.uf || "",
        },
        summary: {
          total: rules.length,
          vigentesAtivas,
          vigenciaFutura,
          inativasUf,
          atendidasWdtech: rules.filter((r) => r.atendidaWdtech).length,
        },
        effectiveContext: buildEffectiveDfeContext(rules),
        rules,
      };
    });
  } finally {
    await sql.end({ timeout: 3 }).catch(() => {});
  }
}

/**
 * Lista os últimos XMLs armazenados em public.mv_ldcto_xml (somente leitura)
 * para auditoria direta das 13 Regras DF-e.
 */
export async function listRecentAnsgXmls(connParams, companyId, { limit = 15 } = {}) {
  const empId = Number(normalizePositiveBigIntId(companyId, "Identificador da empresa"));
  const safeLimit = Math.max(1, Math.min(50, Number(limit) || 15));
  const sql = connectReadOnly(connParams);
  try {
    return await sql.begin(async (tx) => {
      await tx`SET TRANSACTION READ ONLY`;
      const rows = await tx`
        SELECT x.id_ldcto_xml::text AS id_xml,
               x.id_ldcto::text AS id_ldcto,
               COALESCE(TRIM(x.chv_nfe), '') AS chave,
               x.wstatus::text AS status_sefaz,
               COALESCE(TRIM(x.xmotivo), '') AS motivo_sefaz,
               COALESCE(TRIM(d.serie), '') AS serie,
               x.xml_nfe
        FROM public.mv_ldcto_xml x
        JOIN public.mv_ldcto d ON d.id_ldcto = x.id_ldcto
        WHERE d.id_emp = ${empId}
          AND NULLIF(TRIM(COALESCE(x.xml_nfe, '')), '') IS NOT NULL
        ORDER BY x.id_ldcto_xml DESC
        LIMIT ${safeLimit}
      `;
      return rows.map((r) => {
        const xml = String(r.xml_nfe || "");
        const modMatch = xml.match(/<mod>(\d+)<\/mod>/i);
        const nnfMatch = xml.match(/<nNF>(\d+)<\/nNF>/i);
        const dhEmiMatch = xml.match(/<dhEmi>([^<]+)<\/dhEmi>/i);
        const vnfMatch = xml.match(/<vNF>([^<]+)<\/vNF>/i);
        return {
          idXml: r.id_xml,
          idLdcto: r.id_ldcto,
          chave: r.chave,
          modelo: modMatch ? modMatch[1] : r.chave.length === 44 ? r.chave.slice(20, 22) : "",
          numero: nnfMatch ? nnfMatch[1] : "",
          serie: r.serie,
          dhEmi: dhEmiMatch ? dhEmiMatch[1] : "",
          vNF: vnfMatch ? vnfMatch[1] : "",
          statusSefaz: r.status_sefaz || "",
          motivoSefaz: r.motivo_sefaz || "",
        };
      });
    });
  } finally {
    await sql.end({ timeout: 3 }).catch(() => {});
  }
}

export async function readAnsgXmlById(connParams, companyId, idXml) {
  const empId = Number(normalizePositiveBigIntId(companyId, "Identificador da empresa"));
  const xmlId = Number(normalizePositiveBigIntId(idXml, "Identificador do XML"));
  const sql = connectReadOnly(connParams);
  try {
    return await sql.begin(async (tx) => {
      await tx`SET TRANSACTION READ ONLY`;
      const [row] = await tx`
        SELECT x.id_ldcto_xml::text AS id_xml,
               COALESCE(TRIM(x.chv_nfe), '') AS chave,
               x.xml_nfe
        FROM public.mv_ldcto_xml x
        JOIN public.mv_ldcto d ON d.id_ldcto = x.id_ldcto
        WHERE d.id_emp = ${empId} AND x.id_ldcto_xml = ${xmlId}
        LIMIT 1
      `;
      if (!row || !row.xml_nfe) {
        throw new Error(`XML ${xmlId} não localizado para a empresa ${empId}.`);
      }
      return {
        idXml: row.id_xml,
        chave: row.chave,
        xml: String(row.xml_nfe),
      };
    });
  } finally {
    await sql.end({ timeout: 3 }).catch(() => {});
  }
}

/**
 * Motor de Cálculo Oficial NT 2026.008 (v1.01 e v1.02) + LC 214/2025 art. 12:
 * - Regra 14 (v1.02): Valor líquido sem tributos (vUnComLiq, vProdLiq, vProdLiqTot)
 * - Regra 11 (v1.01): Soma da CBS no total da venda (por fora)
 * - Regra 12 (v1.01): Soma do IBS UF no total da venda (por fora)
 * - Regra 13 (v1.01): Soma do IBS Município no total da venda (por fora)
 */
export function calculateNt2026008Values(input = {}) {
  const referenceDate = formatDateIso(input.referenceDate);
  const is2027OrLater = referenceDate >= "2027-01-01";
  const isV102ActiveByDate = referenceDate >= "2026-12-14";

  const sumCbsPorFora =
    typeof input.sumCbsPorFora === "boolean" ? input.sumCbsPorFora : is2027OrLater;
  const sumIbsUfPorFora =
    typeof input.sumIbsUfPorFora === "boolean" ? input.sumIbsUfPorFora : is2027OrLater;
  const sumIbsMunPorFora =
    typeof input.sumIbsMunPorFora === "boolean" ? input.sumIbsMunPorFora : is2027OrLater;
  const exigeValorLiquidoSemTributos =
    typeof input.exigeValorLiquidoSemTributos === "boolean"
      ? input.exigeValorLiquidoSemTributos
      : isV102ActiveByDate;

  const rawItems =
    Array.isArray(input.items) && input.items.length > 0
      ? input.items
      : [
          {
            descricao: input.descricao || "Item simulado",
            quantidade: input.quantidade ?? 1,
            valorUnitarioComercial: input.valorUnitarioComercial ?? input.vUnCom ?? 100,
            desconto: input.desconto ?? input.vDesc ?? 0,
            frete: input.frete ?? input.vFrete ?? 0,
            seguro: input.seguro ?? input.vSeg ?? 0,
            outrasDespesas: input.outrasDespesas ?? input.vOutro ?? 0,
            vIcms: input.vIcms ?? 0,
            vPis: input.vPis ?? 0,
            vCofins: input.vCofins ?? 0,
            vIss: input.vIss ?? 0,
            aliqCbs: input.aliqCbs ?? (is2027OrLater ? 8.8 : 0.9),
            aliqIbsUf: input.aliqIbsUf ?? (is2027OrLater ? 0.05 : 0.1),
            aliqIbsMun: input.aliqIbsMun ?? (is2027OrLater ? 0.05 : 0),
            reducaoIbsPercent: input.reducaoIbsPercent ?? 0,
            reducaoCbsPercent: input.reducaoCbsPercent ?? 0,
          },
        ];

  let vProdTot = 0;
  let vDescTot = 0;
  let vAcessoriosTot = 0;
  let tributosPorDentroTot = 0;
  let vProdLiqTot = 0;
  let vBCTot = 0;
  let vCBSTot = 0;
  let vIBSUFTot = 0;
  let vIBSMunTot = 0;

  const calculatedItems = rawItems.map((it, idx) => {
    const quantidade = Math.max(0, toSafeNumber(it.quantidade, 1));
    const vUnCom = Math.max(0, toSafeNumber(it.valorUnitarioComercial ?? it.vUnCom, 0));
    const vDesc = Math.max(0, toSafeNumber(it.desconto ?? it.vDesc, 0));
    const vFrete = Math.max(0, toSafeNumber(it.frete ?? it.vFrete, 0));
    const vSeg = Math.max(0, toSafeNumber(it.seguro ?? it.vSeg, 0));
    const vOutro = Math.max(0, toSafeNumber(it.outrasDespesas ?? it.vOutro, 0));
    const vIcms = Math.max(0, toSafeNumber(it.vIcms, 0));
    const vPis = Math.max(0, toSafeNumber(it.vPis, 0));
    const vCofins = Math.max(0, toSafeNumber(it.vCofins, 0));
    const vIss = Math.max(0, toSafeNumber(it.vIss, 0));

    const aliqCbsNominal = Math.max(0, toSafeNumber(it.aliqCbs, 0));
    const aliqIbsUfNominal = Math.max(0, toSafeNumber(it.aliqIbsUf, 0));
    const aliqIbsMunNominal = Math.max(0, toSafeNumber(it.aliqIbsMun, 0));
    const redIbs = Math.min(100, Math.max(0, toSafeNumber(it.reducaoIbsPercent, 0)));
    const redCbs = Math.min(100, Math.max(0, toSafeNumber(it.reducaoCbsPercent, 0)));

    const aliqCbsEfetiva = roundDecimal(aliqCbsNominal * (1 - redCbs / 100), 4);
    const aliqIbsUfEfetiva = roundDecimal(aliqIbsUfNominal * (1 - redIbs / 100), 4);
    const aliqIbsMunEfetiva = roundDecimal(aliqIbsMunNominal * (1 - redIbs / 100), 4);

    const vProd = roundDecimal(quantidade * vUnCom, 2);
    const tributosPorDentro = roundDecimal(vIcms + vPis + vCofins + vIss, 2);
    // NT 2026.008 v1.02 (ID 14): valor líquido do item sem tributos embutidos por dentro
    const vProdLiq = roundDecimal(Math.max(0, vProd - vDesc - tributosPorDentro), 2);
    const vUnComLiq = quantidade > 0 ? roundDecimal(vProdLiq / quantidade, 10) : 0;

    // LC 214/2025 art. 12: base IBS/CBS = valor líquido sem tributos por dentro + despesas acessórias
    const vBC = roundDecimal(Math.max(0, vProdLiq + vFrete + vSeg + vOutro), 2);
    const vCBS = roundDecimal((vBC * aliqCbsEfetiva) / 100, 2);
    const vIBSUF = roundDecimal((vBC * aliqIbsUfEfetiva) / 100, 2);
    const vIBSMun = roundDecimal((vBC * aliqIbsMunEfetiva) / 100, 2);
    const vIBS = roundDecimal(vIBSUF + vIBSMun, 2);

    vProdTot = roundDecimal(vProdTot + vProd, 2);
    vDescTot = roundDecimal(vDescTot + vDesc, 2);
    vAcessoriosTot = roundDecimal(vAcessoriosTot + vFrete + vSeg + vOutro, 2);
    tributosPorDentroTot = roundDecimal(tributosPorDentroTot + tributosPorDentro, 2);
    vProdLiqTot = roundDecimal(vProdLiqTot + vProdLiq, 2);
    vBCTot = roundDecimal(vBCTot + vBC, 2);
    vCBSTot = roundDecimal(vCBSTot + vCBS, 2);
    vIBSUFTot = roundDecimal(vIBSUFTot + vIBSUF, 2);
    vIBSMunTot = roundDecimal(vIBSMunTot + vIBSMun, 2);

    return {
      nItem: idx + 1,
      descricao: String(it.descricao || `Item ${idx + 1}`),
      quantidade,
      vUnCom,
      vProd,
      vDesc,
      tributosPorDentro,
      vUnComLiq,
      vProdLiq,
      vBC,
      aliqCbsEfetiva,
      aliqIbsUfEfetiva,
      aliqIbsMunEfetiva,
      vCBS,
      vIBSUF,
      vIBSMun,
      vIBS,
    };
  });

  const vIBSTot = roundDecimal(vIBSUFTot + vIBSMunTot, 2);
  const vNFTotSemPorFora = roundDecimal(Math.max(0, vProdTot - vDescTot + vAcessoriosTot), 2);
  const acrescimoCbsPorFora = sumCbsPorFora ? vCBSTot : 0;
  const acrescimoIbsUfPorFora = sumIbsUfPorFora ? vIBSUFTot : 0;
  const acrescimoIbsMunPorFora = sumIbsMunPorFora ? vIBSMunTot : 0;
  const totalPorForaSomado = roundDecimal(
    acrescimoCbsPorFora + acrescimoIbsUfPorFora + acrescimoIbsMunPorFora,
    2,
  );
  const vNFTot = roundDecimal(vNFTotSemPorFora + totalPorForaSomado, 2);

  const first = calculatedItems[0];
  const xmlPreview = [
    "<!-- Prévia de tags NT 2026.008 (v1.01 e v1.02) / LC 214/2025 art. 12 -->",
    "<det nItem=\"1\">",
    "  <prod>",
    `    <qCom>${first.quantidade.toFixed(4)}</qCom>`,
    `    <vUnCom>${first.vUnCom.toFixed(4)}</vUnCom>`,
    `    <vProd>${first.vProd.toFixed(2)}</vProd>`,
    ...(exigeValorLiquidoSemTributos
      ? [
          `    <vUnComLiq>${first.vUnComLiq.toFixed(4)}</vUnComLiq>`,
          `    <vProdLiq>${first.vProdLiq.toFixed(2)}</vProdLiq>`,
        ]
      : ["    <!-- Regra 14 (vUnComLiq/vProdLiq) inativa para a data selecionada -->"]),
    "  </prod>",
    "  <imposto><IBSCBS><gIBSCBS>",
    `    <vBC>${first.vBC.toFixed(2)}</vBC>`,
    `    <gIBSUF><pIBSUF>${first.aliqIbsUfEfetiva.toFixed(4)}</pIBSUF><vIBSUF>${first.vIBSUF.toFixed(2)}</vIBSUF></gIBSUF>`,
    `    <gIBSMun><pIBSMun>${first.aliqIbsMunEfetiva.toFixed(4)}</pIBSMun><vIBSMun>${first.vIBSMun.toFixed(2)}</vIBSMun></gIBSMun>`,
    `    <gCBS><pCBS>${first.aliqCbsEfetiva.toFixed(4)}</pCBS><vCBS>${first.vCBS.toFixed(2)}</vCBS></gCBS>`,
    "  </gIBSCBS></IBSCBS></imposto>",
    "</det>",
    "<total>",
    ...(exigeValorLiquidoSemTributos
      ? [`  <vProdLiqTot>${vProdLiqTot.toFixed(2)}</vProdLiqTot>`]
      : []),
    `  <vNFTot>${vNFTot.toFixed(2)}</vNFTot>`,
    "</total>",
  ].join("\n");

  return {
    referenceDate,
    regrasAplicadas: {
      regra11SomaCbsPorFora: sumCbsPorFora,
      regra12SomaIbsUfPorFora: sumIbsUfPorFora,
      regra13SomaIbsMunPorFora: sumIbsMunPorFora,
      regra14ValorLiquidoSemTributos: exigeValorLiquidoSemTributos,
    },
    totais: {
      vProdTot,
      vDescTot,
      vAcessoriosTot,
      tributosPorDentroTot,
      vProdLiqTot,
      vBCTot,
      vCBSTot,
      vIBSUFTot,
      vIBSMunTot,
      vIBSTot,
      vNFTotSemPorFora,
      acrescimoCbsPorFora,
      acrescimoIbsUfPorFora,
      acrescimoIbsMunPorFora,
      totalPorForaSomado,
      vNFTot,
    },
    items: calculatedItems,
    fundamentoLegal:
      "LC 214/2025, art. 12 (exclusão de tributos por dentro e cálculo por fora) · NT 2026.008 v1.01 (soma CBS/IBS UF/IBS Mun em vNFTot) · NT 2026.008 v1.02 (vUnComLiq, vProdLiq, vProdLiqTot).",
    xmlPreview,
  };
}

function extractFirstTag(xml, tagName) {
  const m = xml.match(new RegExp(`<${tagName}\\b[^>]*>([^<]*)</${tagName}>`, "i"));
  return m ? m[1].trim() : "";
}

function extractAllBlocks(xml, tagName) {
  const re = new RegExp(`<${tagName}\\b[^>]*>[\\s\\S]*?</${tagName}>`, "gi");
  return xml.match(re) || [];
}

function extractAllTagValues(xml, tagName) {
  const re = new RegExp(`<${tagName}\\b[^>]*>([^<]*)</${tagName}>`, "gi");
  const out = [];
  let m;
  while ((m = re.exec(xml)) !== null) {
    out.push(m[1].trim());
  }
  return out;
}

const CBENEF_REQUIRED_ICMS_CSTS = new Set(["20", "30", "40", "41", "50", "51", "70"]);
const MONO_FUEL_NCM_RE = /^(2710|2711|2207)/;
const ELECTRONIC_TPAG = new Set(["03", "04", "17"]);

/**
 * Audita um XML de NF-e (55) ou NFC-e (65) contra TODAS as 13 Regras DF-e,
 * respeitando a ativação/vigência da UF quando informada em `effectiveContext`.
 */
export function auditDfeXmlAgainstRules(xmlContent, { effectiveContext = null, referenceDate = new Date().toISOString().slice(0, 10) } = {}) {
  const xml = String(xmlContent || "").trim();
  if (!xml || !xml.includes("<")) {
    throw new Error("Informe um XML válido de NF-e ou NFC-e para auditoria.");
  }

  const refDate = formatDateIso(referenceDate);
  const ctx = effectiveContext || {
    exigeCBenef: false,
    excluiIcmsPisCofins: false,
    monofasiaCombustiveisIcms: false,
    obrigaNfe55Cnpj: false,
    reformaTributariaRtc: true,
    vedaNfeRefNfce: false,
    vedaNfcePosSemIntegracao: false,
    exigeRefDevolucaoItem: refDate >= "2026-11-16",
    monofasiaCombustiveisV150: refDate >= "2026-11-03",
    sumCbsPorFora: refDate >= "2027-01-01",
    sumIbsUfPorFora: refDate >= "2027-01-01",
    sumIbsMunPorFora: refDate >= "2027-01-01",
    exigeValorLiquidoSemTributos: refDate >= "2026-12-14",
  };

  const ideBlock = extractAllBlocks(xml, "ide")[0] || "";
  const destBlock = extractAllBlocks(xml, "dest")[0] || "";
  const totalBlock = extractAllBlocks(xml, "total")[0] || "";
  const icmsTotBlock = extractAllBlocks(totalBlock, "ICMSTot")[0] || totalBlock;
  const ibsCbsTotBlock = extractAllBlocks(totalBlock, "IBSCBSTot")[0] || "";
  const detBlocks = extractAllBlocks(xml, "det");
  const pagBlocks = extractAllBlocks(xml, "detPag");

  const mod = extractFirstTag(ideBlock, "mod") || extractFirstTag(xml, "mod");
  const tpNF = extractFirstTag(ideBlock, "tpNF"); // 0=entrada, 1=saída
  const finNFe = extractFirstTag(ideBlock, "finNFe"); // 4=devolução
  const indPres = extractFirstTag(ideBlock, "indPres"); // 1=presencial
  const nNF = extractFirstTag(ideBlock, "nNF");
  const serie = extractFirstTag(ideBlock, "serie");
  const dhEmi = extractFirstTag(ideBlock, "dhEmi");
  const destCnpj = extractFirstTag(destBlock, "CNPJ").replace(/\D/g, "");
  const refNfes = extractAllTagValues(ideBlock, "refNFe");

  const vNF = toSafeNumber(extractFirstTag(icmsTotBlock, "vNF"), 0);
  const vNFTotTag = extractFirstTag(totalBlock, "vNFTot");
  const vNFTot = vNFTotTag !== "" ? toSafeNumber(vNFTotTag, vNF) : vNF;
  const vProdTotTag = toSafeNumber(extractFirstTag(icmsTotBlock, "vProd"), 0);
  const vProdLiqTotTag = extractFirstTag(totalBlock, "vProdLiqTot");
  const vCBSTot = toSafeNumber(extractFirstTag(ibsCbsTotBlock, "vCBS"), 0);
  const vIBSUFTot = toSafeNumber(extractFirstTag(ibsCbsTotBlock, "vIBSUF"), 0);
  const vIBSMunTot = toSafeNumber(extractFirstTag(ibsCbsTotBlock, "vIBSMun"), 0);

  const itemsInfo = detBlocks.map((det, idx) => {
    const prod = extractAllBlocks(det, "prod")[0] || "";
    const imposto = extractAllBlocks(det, "imposto")[0] || "";
    const icms = extractAllBlocks(imposto, "ICMS")[0] || "";
    const pis = extractAllBlocks(imposto, "PIS")[0] || "";
    const cofins = extractAllBlocks(imposto, "COFINS")[0] || "";
    const ibscbs = extractAllBlocks(imposto, "IBSCBS")[0] || "";
    const ncm = extractFirstTag(prod, "NCM").replace(/\D/g, "");
    const cBenef = extractFirstTag(prod, "cBenef");
    const cstIcms = extractFirstTag(icms, "CST");
    const vIcms = toSafeNumber(extractFirstTag(icms, "vICMS"), 0);
    const vProd = toSafeNumber(extractFirstTag(prod, "vProd"), 0);
    const vDesc = toSafeNumber(extractFirstTag(prod, "vDesc"), 0);
    const qCom = toSafeNumber(extractFirstTag(prod, "qCom"), 0);
    const vUnComLiq = extractFirstTag(prod, "vUnComLiq");
    const vProdLiq = extractFirstTag(prod, "vProdLiq");
    const vBcPis = toSafeNumber(extractFirstTag(pis, "vBC"), 0);
    const vBcCofins = toSafeNumber(extractFirstTag(cofins, "vBC"), 0);
    const cstIbsCbs = extractFirstTag(ibscbs, "CST");
    const cClassTrib = extractFirstTag(ibscbs, "cClassTrib");
    const hasComb = /<comb\b/i.test(prod) || MONO_FUEL_NCM_RE.test(ncm);
    const hasIcmsMono = /<ICMS(?:02|15|53|61)\b/i.test(icms) || /<qBCMono>/i.test(icms);
    const hasIbsCbsMono = /<gIBSCBSMono\b/i.test(ibscbs);
    const hasItemRef = /<DFeReferenciado\b|<nItemRef\b|<refItem\b/i.test(det);
    return {
      nItem: idx + 1,
      ncm,
      cBenef,
      cstIcms,
      vIcms,
      vProd,
      vDesc,
      qCom,
      vUnComLiq,
      vProdLiq,
      vBcPis,
      vBcCofins,
      hasIbsCbs: Boolean(ibscbs),
      cstIbsCbs,
      cClassTrib,
      hasComb,
      hasIcmsMono,
      hasIbsCbsMono,
      hasItemRef,
    };
  });

  const findings = [];
  const pushFinding = (ruleId, status, activeInUf, detail) => {
    const meta = CATALOG_BY_ID.get(ruleId);
    findings.push({
      id: ruleId,
      codigo: meta?.codigo || `REGRA_DFE_${ruleId}`,
      descricao: meta?.descricao || "",
      legislacao: meta?.legislacao || "",
      ativoNaUf: Boolean(activeInUf),
      status, // conforme | violacao | alerta | nao_aplicavel
      detail,
    });
  };

  // ID 1: cBenef (NT 2019.001)
  const itemsNeedingCBenef = itemsInfo.filter((i) => CBENEF_REQUIRED_ICMS_CSTS.has(i.cstIcms));
  const missingCBenef = itemsNeedingCBenef.filter((i) => !i.cBenef);
  if (itemsNeedingCBenef.length === 0) {
    pushFinding(1, "nao_aplicavel", ctx.exigeCBenef, "Nenhum item com CST de ICMS sujeito a cBenef (20, 30, 40, 41, 50, 51, 70).");
  } else if (missingCBenef.length > 0) {
    pushFinding(
      1,
      ctx.exigeCBenef ? "violacao" : "alerta",
      ctx.exigeCBenef,
      `${missingCBenef.length} item(ns) com CST de benefício sem tag <cBenef> (itens: ${missingCBenef.map((i) => i.nItem).join(", ")}).`,
    );
  } else {
    pushFinding(1, "conforme", ctx.exigeCBenef, `Todos os ${itemsNeedingCBenef.length} item(ns) com benefício informam <cBenef>.`);
  }

  // ID 2: Exclusão do ICMS da BC de PIS/COFINS (MP 1.159/2023)
  const pisCofinsCheck = itemsInfo.filter((i) => i.vIcms > 0 && (i.vBcPis > 0 || i.vBcCofins > 0));
  const icmsNotExcluded = pisCofinsCheck.filter((i) => {
    const maxExpected = roundDecimal(Math.max(0, i.vProd - i.vDesc - i.vIcms) + 0.05, 2);
    return (i.vBcPis > 0 && i.vBcPis > maxExpected) || (i.vBcCofins > 0 && i.vBcCofins > maxExpected);
  });
  if (pisCofinsCheck.length === 0) {
    pushFinding(2, "nao_aplicavel", ctx.excluiIcmsPisCofins, "Documento sem combinação de vICMS > 0 e base de PIS/COFINS destacada.");
  } else if (icmsNotExcluded.length > 0) {
    pushFinding(
      2,
      ctx.excluiIcmsPisCofins ? "violacao" : "alerta",
      ctx.excluiIcmsPisCofins,
      `${icmsNotExcluded.length} item(ns) possuem vBC de PIS/COFINS sem exclusão do vICMS (itens: ${icmsNotExcluded.map((i) => i.nItem).join(", ")}).`,
    );
  } else {
    pushFinding(2, "conforme", ctx.excluiIcmsPisCofins, "Base de cálculo de PIS/COFINS compatível com a exclusão do ICMS.");
  }

  // ID 3: Tributação Monofásica sobre Combustíveis ICMS (LC 192/2022 - NT 2023.001)
  const fuelItems = itemsInfo.filter((i) => i.hasComb);
  if (fuelItems.length === 0) {
    pushFinding(3, "nao_aplicavel", ctx.monofasiaCombustiveisIcms, "XML não contém itens de combustível (NCM 2710/2711/2207 ou grupo <comb>).");
  } else {
    const missingMono = fuelItems.filter((i) => !i.hasIcmsMono);
    if (missingMono.length > 0) {
      pushFinding(
        3,
        ctx.monofasiaCombustiveisIcms ? "violacao" : "alerta",
        ctx.monofasiaCombustiveisIcms,
        `${missingMono.length} item(ns) de combustível sem grupo ICMS monofásico (ICMS02/15/53/61).`,
      );
    } else {
      pushFinding(3, "conforme", ctx.monofasiaCombustiveisIcms, `Todos os ${fuelItems.length} item(ns) de combustível possuem ICMS monofásico.`);
    }
  }

  // ID 4: Emissão obrigatória de NF-e modelo 55 para CNPJ (Ajuste SINIEF 11/25)
  if (mod === "65" && destCnpj.length === 14) {
    pushFinding(
      4,
      ctx.obrigaNfe55Cnpj ? "violacao" : "alerta",
      ctx.obrigaNfe55Cnpj,
      `NFC-e (modelo 65) emitida para destinatário CNPJ (${destCnpj}). Pelo Ajuste SINIEF 11/25 deve ser emitida NF-e modelo 55.`,
    );
  } else {
    pushFinding(
      4,
      "conforme",
      ctx.obrigaNfe55Cnpj,
      mod === "55"
        ? "Documento já é NF-e modelo 55."
        : "NFC-e sem destinatário CNPJ (consumidor PF ou não identificado).",
    );
  }

  // ID 5: Reforma Tributária do Consumo — Adequações NF-e / NFC-e (NT 2025.002-RTC)
  const itemsWithIbsCbs = itemsInfo.filter((i) => i.hasIbsCbs);
  const invalidIbsCbs = itemsWithIbsCbs.filter(
    (i) => !/^\d{3}$/.test(i.cstIbsCbs) || !/^\d{6}$/.test(i.cClassTrib) || !i.cClassTrib.startsWith(i.cstIbsCbs),
  );
  if (itemsInfo.length === 0) {
    pushFinding(5, "alerta", ctx.reformaTributariaRtc, "Nenhum item <det> encontrado no XML.");
  } else if (itemsWithIbsCbs.length === 0) {
    pushFinding(
      5,
      ctx.reformaTributariaRtc ? "alerta" : "nao_aplicavel",
      ctx.reformaTributariaRtc,
      "XML ainda não contém o grupo <IBSCBS> nos itens (verificar obrigatoriedade conforme CRT/regime e vigência 2026/2027).",
    );
  } else if (invalidIbsCbs.length > 0) {
    pushFinding(
      5,
      "violacao",
      ctx.reformaTributariaRtc,
      `${invalidIbsCbs.length} item(ns) com <CST> / <cClassTrib> inválidos ou incompatíveis no grupo <IBSCBS>.`,
    );
  } else {
    pushFinding(
      5,
      "conforme",
      ctx.reformaTributariaRtc,
      `${itemsWithIbsCbs.length}/${itemsInfo.length} item(ns) com <IBSCBS>, CST e cClassTrib coerentes${ibsCbsTotBlock ? " e <IBSCBSTot> presente" : ""}.`,
    );
  }

  // ID 6: Vedada emissão de NF-e referenciando NFC-e (Ajuste SINIEF 32/25)
  const refNfces = refNfes.filter((k) => k.replace(/\D/g, "").length === 44 && k.replace(/\D/g, "").slice(20, 22) === "65");
  if (mod === "55" && refNfces.length > 0) {
    pushFinding(
      6,
      ctx.vedaNfeRefNfce ? "violacao" : "alerta",
      ctx.vedaNfeRefNfce,
      `NF-e referencia ${refNfces.length} chave(s) de NFC-e (modelo 65), vedado pelo Ajuste SINIEF 32/25.`,
    );
  } else {
    pushFinding(6, "conforme", ctx.vedaNfeRefNfce, "Nenhuma NF-e referenciando chave de NFC-e (modelo 65).");
  }

  // ID 7: Vedada NFC-e presencial POS sem integração (IN GSE 1608/2025)
  if (mod === "65" && indPres === "1") {
    const posSemIntegracao = pagBlocks.filter((p) => {
      const tPag = extractFirstTag(p, "tPag");
      if (!ELECTRONIC_TPAG.has(tPag)) return false;
      const tpIntegra = extractFirstTag(p, "tpIntegra");
      return tpIntegra !== "1";
    });
    if (posSemIntegracao.length > 0) {
      pushFinding(
        7,
        ctx.vedaNfcePosSemIntegracao ? "violacao" : "alerta",
        ctx.vedaNfcePosSemIntegracao,
        `${posSemIntegracao.length} pagamento(s) eletrônico(s) (cartão/PIX) em NFC-e presencial sem <tpIntegra>1</tpIntegra>.`,
      );
    } else {
      pushFinding(7, "conforme", ctx.vedaNfcePosSemIntegracao, "Pagamentos da NFC-e presencial em conformidade com integração TEF/POS.");
    }
  } else {
    pushFinding(7, "nao_aplicavel", ctx.vedaNfcePosSemIntegracao, "Regra aplicável apenas a NFC-e (modelo 65) presencial (indPres=1).");
  }

  // ID 8: Referenciamento item a item na devolução (NT 2025.002 - VC02-14)
  if (mod === "55" && finNFe === "4") {
    const missingItemRef = itemsInfo.filter((i) => !i.hasItemRef);
    if (missingItemRef.length > 0) {
      pushFinding(
        8,
        ctx.exigeRefDevolucaoItem ? "violacao" : "alerta",
        ctx.exigeRefDevolucaoItem,
        `NF-e de devolução (finNFe=4) com ${missingItemRef.length} item(ns) sem referenciamento item a item (VC02-14).`,
      );
    } else {
      pushFinding(8, "conforme", ctx.exigeRefDevolucaoItem, "NF-e de devolução possui referenciamento item a item em todos os itens.");
    }
  } else {
    pushFinding(8, "nao_aplicavel", ctx.exigeRefDevolucaoItem, "Regra aplicável apenas a NF-e de devolução (modelo 55 e finNFe=4).");
  }

  // ID 9: Reformulação da tributação monofásica de combustíveis (NT 2025.002-RTC v1.50)
  if (fuelItems.length === 0) {
    pushFinding(9, "nao_aplicavel", ctx.monofasiaCombustiveisV150, "Nenhum combustível identificado no XML para monofasia IBS/CBS (v1.50).");
  } else {
    const missingMonoRtc = fuelItems.filter((i) => i.hasIbsCbs && (i.cstIbsCbs !== "620" || !i.hasIbsCbsMono));
    if (missingMonoRtc.length > 0) {
      pushFinding(
        9,
        ctx.monofasiaCombustiveisV150 ? "violacao" : "alerta",
        ctx.monofasiaCombustiveisV150,
        `${missingMonoRtc.length} item(ns) de combustível sem CST 620 ou grupo <gIBSCBSMono> conforme NT 2025.002-RTC v1.50.`,
      );
    } else {
      pushFinding(9, "conforme", ctx.monofasiaCombustiveisV150, "Itens de combustível em conformidade com CST 620 / <gIBSCBSMono>.");
    }
  }

  // IDs 11, 12, 13: Soma por fora de CBS, IBS UF e IBS Município em vNFTot (NT 2026.008 v1.01)
  const expectedPorFora =
    (ctx.sumCbsPorFora ? vCBSTot : 0) +
    (ctx.sumIbsUfPorFora ? vIBSUFTot : 0) +
    (ctx.sumIbsMunPorFora ? vIBSMunTot : 0);
  const vNFTotDiff = roundDecimal(vNFTot - (vNF + expectedPorFora), 2);
  const checkPorForaRule = (ruleId, activeFlag, taxName, taxVal) => {
    if (taxVal <= 0) {
      pushFinding(
        ruleId,
        "nao_aplicavel",
        activeFlag,
        `${taxName} zerado ou não destacado no totalizador <IBSCBSTot>.`,
      );
      return;
    }
    if (!activeFlag) {
      pushFinding(
        ruleId,
        "conforme",
        false,
        `Regra ainda não vigente na data ${refDate}; ${taxName} (${taxVal.toFixed(2)}) não exige soma em <vNFTot>.`,
      );
      return;
    }
    if (vNFTotTag === "" || Math.abs(vNFTotDiff) > 0.05) {
      pushFinding(
        ruleId,
        "violacao",
        true,
        `${taxName} (${taxVal.toFixed(2)}) deveria compor <vNFTot> por fora (vNF=${vNF.toFixed(2)}, esperado vNFTot=${(vNF + expectedPorFora).toFixed(2)}, encontrado=${vNFTotTag === "" ? "ausente" : vNFTot.toFixed(2)}).`,
      );
    } else {
      pushFinding(
        ruleId,
        "conforme",
        true,
        `${taxName} (${taxVal.toFixed(2)}) corretamente somado por fora em <vNFTot> (${vNFTot.toFixed(2)}).`,
      );
    }
  };
  checkPorForaRule(11, ctx.sumCbsPorFora, "CBS", vCBSTot);
  checkPorForaRule(12, ctx.sumIbsUfPorFora, "IBS UF", vIBSUFTot);
  checkPorForaRule(13, ctx.sumIbsMunPorFora, "IBS Município", vIBSMunTot);

  // ID 14: Valor líquido sem tributos — vUnComLiq / vProdLiq / vProdLiqTot (NT 2026.008 v1.02)
  const itemsMissingLiq = itemsInfo.filter((i) => i.vUnComLiq === "" || i.vProdLiq === "");
  const missingTotLiq = vProdLiqTotTag === "";
  if (itemsInfo.length === 0) {
    pushFinding(14, "alerta", ctx.exigeValorLiquidoSemTributos, "Nenhum item encontrado para validar vUnComLiq/vProdLiq.");
  } else if (itemsMissingLiq.length > 0 || missingTotLiq) {
    pushFinding(
      14,
      ctx.exigeValorLiquidoSemTributos ? "violacao" : "alerta",
      ctx.exigeValorLiquidoSemTributos,
      `Tags NT 2026.008 v1.02 ausentes: ${itemsMissingLiq.length} item(ns) sem <vUnComLiq>/<vProdLiq>${missingTotLiq ? " e <vProdLiqTot> ausente no total" : ""}.`,
    );
  } else {
    const sumItemLiq = roundDecimal(
      itemsInfo.reduce((acc, i) => acc + toSafeNumber(i.vProdLiq, 0), 0),
      2,
    );
    const declaredTotLiq = roundDecimal(toSafeNumber(vProdLiqTotTag, 0), 2);
    if (Math.abs(sumItemLiq - declaredTotLiq) > 0.05) {
      pushFinding(
        14,
        "violacao",
        ctx.exigeValorLiquidoSemTributos,
        `Divergência aritmética: soma de <vProdLiq> (${sumItemLiq.toFixed(2)}) difere de <vProdLiqTot> (${declaredTotLiq.toFixed(2)}).`,
      );
    } else {
      pushFinding(
        14,
        "conforme",
        ctx.exigeValorLiquidoSemTributos,
        `Tags <vUnComLiq>, <vProdLiq> e <vProdLiqTot> (${declaredTotLiq.toFixed(2)}) presentes e consistentes (vProd=${vProdTotTag.toFixed(2)}).`,
      );
    }
  }

  const summary = {
    totalRegras: findings.length,
    conformes: findings.filter((f) => f.status === "conforme").length,
    violacoes: findings.filter((f) => f.status === "violacao").length,
    alertas: findings.filter((f) => f.status === "alerta").length,
    naoAplicaveis: findings.filter((f) => f.status === "nao_aplicavel").length,
  };

  return {
    referenceDate: refDate,
    documento: {
      modelo: mod || "Não identificado",
      numero: nNF || "—",
      serie: serie || "—",
      dhEmi: dhEmi || "—",
      tpNF: tpNF === "0" ? "Entrada" : tpNF === "1" ? "Saída" : "—",
      finNFe: finNFe || "1",
      itens: itemsInfo.length,
      vNF,
      vNFTot,
      vProdLiqTot: vProdLiqTotTag === "" ? null : toSafeNumber(vProdLiqTotTag, 0),
    },
    summary,
    findings,
  };
}
