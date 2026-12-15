import postgres from "postgres";
import { randomUUID } from "node:crypto";
import { loadSavedCompanyProfile } from "./company-profile.mjs";
import { REGIME_IDS, resolveFiscalRegime } from "./fiscal-regime.mjs";
import { normalizePositiveBigIntId } from "./ids.mjs";
import { getNcmStatus, loadLocalNcm, syncOfficialNcm } from "./ncm.mjs";
import { normalizeNcm } from "../src/services/fiscal-local-core.js";
import { getDataDir } from "./store.mjs";

const RFB_REGULAR_ORIGIN = "http://127.0.0.1:8080";
const RFB_NCM_APLICAVEL_PATH = "/api/calculadora/dados-abertos/classificacoes-tributarias/ncm-aplicavel";
const activeJobs = new Map();

function connectAnsg(connParams) {
  return postgres({
    host: connParams.host,
    port: Number(connParams.port) || 5432,
    database: connParams.database,
    username: connParams.user,
    password: connParams.password,
    ssl: connParams.sslMode === "require" ? "require" : connParams.sslMode === "prefer" ? "prefer" : false,
    max: 1,
    connect_timeout: 8,
    idle_timeout: 5,
  });
}

function toNum(v) {
  return v === null || v === undefined ? null : Number(v);
}

// Regras candidatas por NCM (LC 214/2025) — validadas contra a calculadora oficial RFB quando disponível
const NCM_CANDIDATE_RULES = [
  {
    re: /^(4901|4902)/,
    cst: "410",
    classtrib: "410008",
    motivo: "Imunidade constitucional: livros, jornais e periódicos (LC 214/2025, art. 9º)",
  },
  {
    re: /^(2710|2711|2207)/,
    cst: "620",
    classtrib: "620001",
    motivo: "Tributação monofásica de combustíveis (LC 214/2025, art. 172)",
  },
  {
    re: /^(1006|07133|0401|0402|0901|1507|1701|1101|1102|1106|0201|0202|0203|0207|0302|0303|0304|040510|19059090|25010020)/,
    cst: "200",
    classtrib: "200003",
    motivo: "Cesta Básica Nacional de Alimentos — Anexo I LC 214/2025 (alíquota zero / red. 100%)",
  },
  {
    re: /^(070[1-9]|0710|080[1-9]|0810|0407)/,
    cst: "200",
    classtrib: "200014",
    motivo: "Produtos hortícolas, frutas e ovos — Anexo XV LC 214/2025 (red. 100%)",
  },
  {
    re: /^961900/,
    cst: "200",
    classtrib: "200013",
    motivo: "Absorventes e tampões higiênicos — Art. 147 LC 214/2025 (red. 100%)",
  },
  {
    re: /^(3003|3004)/,
    cst: "200",
    classtrib: "200009",
    motivo: "Medicamentos registrados na Anvisa — Art. 146 / Anexo XIV LC 214/2025 (red. 100%)",
  },
  {
    re: /^(3401|3402|3306|960321|481810|28289011)/,
    cst: "200",
    classtrib: "200035",
    motivo: "Produtos de higiene pessoal e limpeza — Anexo VIII LC 214/2025 (red. 60%)",
  },
  {
    re: /^(0204|0206|0210|0403|0404|0406|1103|1104|1509|1512|1601|1602|1902|1905|2002|2005|2009)/,
    cst: "200",
    classtrib: "200034",
    motivo: "Alimentos destinados ao consumo humano — Anexo VII LC 214/2025 (red. 60%)",
  },
];

const REGIME_LABELS = {
  mei: "MEI (Microempreendedor Individual)",
  simples_nacional: "Simples Nacional (Recolhimento pelo DAS)",
  simples_nacional_regular_ibscbs: "Simples Nacional — Opção Regular IBS/CBS (Híbrido)",
  lucro_presumido: "Regime Normal — Lucro Presumido",
  lucro_real: "Regime Normal — Lucro Real",
  regime_normal_crt3: "Regime Normal — Lucro Presumido / Real (CRT 3)",
};

/**
 * Resolve a política de regras IBS/CBS conforme o regime tributário da empresa e a data de vigência.
 */
export function resolveCompanyRegimePolicy({
  crt = "",
  cnpj = "",
  opcaoPeloSimples = null,
  opcaoPeloMei = null,
  savedProfile = null,
  referenceDate = new Date().toISOString().slice(0, 10),
  regimeOverride = null,
} = {}) {
  const refDate = /^\d{4}-\d{2}-\d{2}$/.test(String(referenceDate || ""))
    ? String(referenceDate)
    : new Date().toISOString().slice(0, 10);
  const crtStr = String(crt ?? "").trim();
  const cnpjDigits = String(cnpj || "").replace(/\D/g, "");

  let regimeId = null;
  let origem = "CRT ANSG";
  let confirmed = false;

  if (regimeOverride && REGIME_IDS.includes(regimeOverride)) {
    regimeId = regimeOverride;
    origem = "Seleção explícita na operação";
    confirmed = true;
  } else {
    const confirmations = Array.isArray(savedProfile?.regimeConfirmations) ? savedProfile.regimeConfirmations : [];
    const activeConf = confirmations.find(
      (c) => c && c.cnpj === cnpjDigits && c.crt === crtStr && c.validFrom <= refDate && refDate <= c.validTo,
    );
    const resolved = resolveFiscalRegime({ crtAnsg: crtStr, cnpj: cnpjDigits }, activeConf || null, refDate);
    if (resolved.regime) {
      regimeId = resolved.regime;
      origem = resolved.source;
      confirmed = resolved.confirmed;
    } else if (opcaoPeloMei === true || crtStr === "4") {
      regimeId = "mei";
      origem = crtStr === "4" ? "CRT 4 (ANSG)" : "Receita Federal (MEI)";
      confirmed = true;
    } else if (["0", "1", "2"].includes(crtStr) || opcaoPeloSimples === true) {
      regimeId = "simples_nacional";
      origem = opcaoPeloSimples === true ? `ANSG (CRT ${crtStr || "—"}) · Confirmado RFB` : `ANSG (CRT ${crtStr})`;
      confirmed = refDate < "2027-01-01";
    } else if (crtStr === "3" || opcaoPeloSimples === false) {
      regimeId = "regime_normal_crt3";
      origem = crtStr === "3" ? "ANSG (CRT 3)" : "Receita Federal (Não optante Simples)";
      confirmed = false;
    } else {
      regimeId = "regime_normal_crt3";
      origem = "CRT não informado — revisar em Configurações → Empresa";
      confirmed = false;
    }
  }

  const is2027OrLater = refDate >= "2027-01-01";

  if (regimeId === "mei") {
    return {
      regimeId,
      regimeLabel: REGIME_LABELS.mei,
      origem,
      confirmed,
      referenceDate: refDate,
      estrategia: "mei_dispensa",
      estrategiaLabel: "Dispensa SIMEI / Não incidência regular (CST 410 / 410029)",
      fundamentoLegal: "LC 123/2006 (SIMEI) · LC 214/2025, art. 26",
      explicacao:
        "Empresas do MEI não destacam IBS/CBS no regime regular. Todos os produtos recebem regra de não incidência/dispensa (CST 410) e as grades regulares não são alteradas.",
      permiteAtualizarGrades: false,
      usaValidacaoNcmRfb: false,
    };
  }

  if (regimeId === "simples_nacional" && !is2027OrLater) {
    return {
      regimeId,
      regimeLabel: REGIME_LABELS.simples_nacional,
      origem,
      confirmed,
      referenceDate: refDate,
      estrategia: "simples_2026_dispensa",
      estrategiaLabel: "Dispensa do Ano-Teste 2026 — Simples Nacional pelo DAS (CST 410 / 410031)",
      fundamentoLegal: "LC 214/2025, art. 348 · LC 123/2006 · Resolução CGSN nº 196/2026",
      explicacao:
        "Em 2026, empresas do Simples Nacional (DAS) são dispensadas do recolhimento teste de IBS (0,1%) e CBS (0,9%). Aplica CST 410 / cClassTrib 410031 sem gravar alíquotas teste nas grades. Para já preparar a segregação por NCM de 2027, altere a vigência para 2027.",
      permiteAtualizarGrades: false,
      usaValidacaoNcmRfb: false,
    };
  }

  if (regimeId === "simples_nacional" && is2027OrLater) {
    return {
      regimeId,
      regimeLabel: REGIME_LABELS.simples_nacional,
      origem,
      confirmed,
      referenceDate: refDate,
      estrategia: "simples_2027_das",
      estrategiaLabel: "Simples Nacional (DAS 2027+) — Segregação de receitas por NCM/Anexos",
      fundamentoLegal: "LC 123/2006 · LC 214/2025 · LC 227/2026 · Resolução CGSN nº 196/2026",
      explicacao:
        "A partir de 2027, o Simples Nacional (DAS) recolhe IBS/CBS por dentro do DAS, segregando produtos com alíquota zero, redução, imunidade e monofasia por NCM (validados na RFB). Grades regulares ficam preservadas sem destaque fora do DAS.",
      permiteAtualizarGrades: false,
      usaValidacaoNcmRfb: true,
    };
  }

  if (regimeId === "simples_nacional_regular_ibscbs") {
    return {
      regimeId,
      regimeLabel: REGIME_LABELS.simples_nacional_regular_ibscbs,
      origem,
      confirmed,
      referenceDate: refDate,
      estrategia: "regime_regular",
      estrategiaLabel: "Simples Nacional Híbrido — Recolhimento Regular de IBS/CBS fora do DAS",
      fundamentoLegal: "LC 214/2025, art. 41 · LC 123/2006 · Resolução CGSN nº 196/2026",
      explicacao:
        "Optante pelo recolhimento regular de IBS/CBS fora do DAS: aplica integralmente as regras de tributação regular, alíquota zero, reduções, imunidade e monofasia por NCM validadas na RFB (em fs_config_trib e grades).",
      permiteAtualizarGrades: true,
      usaValidacaoNcmRfb: true,
    };
  }

  return {
    regimeId,
    regimeLabel: REGIME_LABELS[regimeId] || REGIME_LABELS.regime_normal_crt3,
    origem,
    confirmed,
    referenceDate: refDate,
    estrategia: "regime_regular",
    estrategiaLabel: `Regime Regular (${REGIME_LABELS[regimeId] || "Lucro Presumido / Real"}) — IBS e CBS integrais + Anexos LC 214/2025`,
    fundamentoLegal: is2027OrLater
      ? "EC 132/2023 · LC 214/2025 · Decreto nº 12.955/2026"
      : "LC 214/2025, arts. 4º a 15 e art. 343 (fase de teste 2026) · Decreto nº 12.955/2026",
    explicacao:
      "Empresa no Regime Normal (Lucro Real/Presumido): sujeita ao destaque de IBS e CBS com não cumulatividade plena. Aplica todas as classificações por NCM/EAN/CST validadas na RFB em fs_config_trib e nas grades.",
    permiteAtualizarGrades: true,
    usaValidacaoNcmRfb: true,
  };
}

async function validatePairsWithOfficialRfb(pairs, referenceDate, fetchImpl = fetch, onPairProgress = null) {
  const results = new Map();
  let rfbOnline = false;
  if (pairs.length === 0) return { results, rfbOnline: false };

  try {
    const ping = await fetchImpl(`${RFB_REGULAR_ORIGIN}/api/calculadora/dados-abertos/versao`, {
      signal: AbortSignal.timeout(2000),
    });
    rfbOnline = ping.ok;
  } catch {
    rfbOnline = false;
  }
  if (!rfbOnline) return { results, rfbOnline: false };

  const batchSize = 12;
  let done = 0;
  for (let i = 0; i < pairs.length; i += batchSize) {
    const slice = pairs.slice(i, i + batchSize);
    await Promise.all(
      slice.map(async ({ ncm, classtrib }) => {
        const key = `${ncm}|${classtrib}`;
        try {
          const url = `${RFB_REGULAR_ORIGIN}${RFB_NCM_APLICAVEL_PATH}?cClassTrib=${encodeURIComponent(classtrib)}&ncm=${encodeURIComponent(ncm)}&dataOcorrenciaFatoGerador=${encodeURIComponent(referenceDate)}`;
          const res = await fetchImpl(url, { signal: AbortSignal.timeout(4000) });
          if (res.ok) {
            const json = await res.json();
            if (typeof json?.valido === "boolean") {
              results.set(key, json.valido);
            }
          }
        } catch {
          // Mantém sem veto em caso de falha transitória
        }
      }),
    );
    done = Math.min(pairs.length, i + slice.length);
    if (typeof onPairProgress === "function") {
      onPairProgress(done, pairs.length);
    }
  }

  return { results, rfbOnline: true };
}

export function resolveRuleForProduct({
  ncm,
  cstAtual,
  perfil,
  regimePolicy,
  mapaCst,
  mapaCt,
  rfbValidation = new Map(),
  rfbOnline = false,
}) {
  const n = String(ncm || "").replace(/\D/g, "");
  const cstCur = String(cstAtual || "").trim();

  const pick = (cstCode, ctCode, motivo, validadoRfb = false, customDescPrefix = "") => {
    const cstRow = mapaCst.get(cstCode);
    const ctRow = mapaCt.get(ctCode) || [...mapaCt.values()].find((c) => c.cst === cstCode);
    if (!cstRow || !ctRow) return null;
    const baseName = ctRow.nome_classtrib || cstRow.descricao || "";
    const descricao = customDescPrefix
      ? `${customDescPrefix} (${ctRow.classtrib}) - ${baseName}`.slice(0, 100)
      : `${ctRow.classtrib} - ${baseName}`.slice(0, 100);
    return {
      idCstIbsCbs: String(cstRow.id_cst_ibs_cbs),
      cst: cstRow.cst,
      cstDescricao: cstRow.descricao || "",
      idClassTrib: String(ctRow.id_classtrib),
      classtrib: ctRow.classtrib,
      nomeClassTrib: ctRow.nome_classtrib || "",
      descricao,
      lc214: ctRow.lc_214_25 || regimePolicy?.fundamentoLegal || "LC 214/2025",
      reducaoIbs: toNum(ctRow.p_red_ibs),
      reducaoCbs: toNum(ctRow.p_red_cbs),
      motivo,
      validadoRfb,
    };
  };

  // 1. MEI — Dispensa / Não incidência SIMEI
  if (regimePolicy?.estrategia === "mei_dispensa") {
    return (
      pick(
        "410",
        "410029",
        "MEI (SIMEI): dispensado de destaque regular de IBS/CBS (LC 123/2006 · LC 214/2025, art. 26)",
        false,
        "MEI Dispensa",
      ) ||
      pick(
        "410",
        "410999",
        "MEI (SIMEI): operação sem incidência regular de IBS/CBS (LC 123/2006 · LC 214/2025)",
        false,
        "MEI Dispensa",
      )
    );
  }

  // 2. Simples Nacional pelo DAS em 2026 — Dispensa legal do Ano-Teste 2026
  if (regimePolicy?.estrategia === "simples_2026_dispensa") {
    return (
      pick(
        "410",
        "410031",
        "Simples Nacional (DAS) — Dispensa legal da fase de teste 2026 (LC 214/2025, art. 348 · Res. CGSN 196/2026)",
        false,
        "Simples DAS 2026",
      ) ||
      pick(
        "410",
        "410029",
        "Simples Nacional (DAS) — Dispensa legal da fase de teste 2026 (LC 214/2025, art. 348 · Res. CGSN 196/2026)",
        false,
        "Simples DAS 2026",
      )
    );
  }

  // 3. Regras por NCM (Regime Regular OU Simples Nacional DAS 2027+ com segregação de receitas)
  const isSimplesDas2027 = regimePolicy?.estrategia === "simples_2027_das";
  const prefixTag = isSimplesDas2027 ? "Simples DAS" : "";

  if (n.length === 8) {
    for (const rule of NCM_CANDIDATE_RULES) {
      if (!rule.re.test(n)) continue;
      const key = `${n}|${rule.classtrib}`;
      if (rfbOnline && rfbValidation.has(key) && rfbValidation.get(key) === false) {
        continue;
      }
      const ok = rfbOnline && rfbValidation.get(key) === true;
      const regimeNote = isSimplesDas2027 ? " · Segregação PGDAS-D (Simples DAS 2027+)" : ` · ${regimePolicy?.regimeLabel || ""}`;
      const chosen = pick(
        rule.cst,
        rule.classtrib,
        `${rule.motivo}${regimeNote}${ok ? " [Validado RFB]" : ""}`,
        ok,
        prefixTag,
      );
      if (chosen) return chosen;
    }
  }

  // Padrão da empresa em cg_emp_par (se cadastrado explicitamente no ERP)
  if (perfil?.padraoCst && perfil?.padraoClassTrib) {
    const chosen = pick(
      perfil.padraoCst,
      perfil.padraoClassTrib,
      `Classificação padrão configurada na empresa (${regimePolicy?.regimeLabel || perfil.regime})`,
      false,
      prefixTag,
    );
    if (chosen) return chosen;
  }

  // Regra Geral
  const motivoGeral = isSimplesDas2027
    ? `Regra geral Simples Nacional (DAS 2027+) · Recolhimento unificado no DAS (CST/CSOSN atual ${cstCur || "padrão"}) · LC 123/2006 e Res. CGSN 196/2026`
    : `Regra geral LC 214/2025 (${regimePolicy?.regimeLabel || perfil?.regime || "Regime Normal"} · tributação integral · CST atual ${cstCur || "padrão"})`;
  return pick("000", "000001", motivoGeral, rfbOnline, prefixTag);
}

async function readCompanyProfile(tx, empId, { dataDir = getDataDir(), referenceDate, regimeOverride } = {}) {
  const [row] = await tx`
    SELECT e.id_emp::text AS id_emp,
           COALESCE(e.razao, '') AS razao,
           COALESCE(e.fantasia, '') AS fantasia,
           COALESCE(e.cnpj, '') AS cnpj,
           e.crt,
           COALESCE(TRIM(cb.cst), '') AS padrao_cst,
           COALESCE(TRIM(ct.classtrib), '') AS padrao_classtrib
    FROM public.cg_emp e
    LEFT JOIN public.cg_emp_par par ON par.id_emp = e.id_emp
    LEFT JOIN public.tb_cst_ibs_cbs cb ON cb.id_cst_ibs_cbs = par.id_cst_ibs_cbs
    LEFT JOIN public.tb_classtrib ct ON ct.id_classtrib = par.id_classtrib
    WHERE e.id_emp = ${empId}
    LIMIT 1
  `;
  if (!row) return null;
  const savedProfile = await loadSavedCompanyProfile(empId, dataDir).catch(() => null);
  const crtStr = row.crt === null || row.crt === undefined ? "" : String(row.crt).trim();
  const regimePolicy = resolveCompanyRegimePolicy({
    crt: crtStr,
    cnpj: row.cnpj,
    opcaoPeloSimples: savedProfile?.opcaoPeloSimples ?? null,
    opcaoPeloMei: savedProfile?.opcaoPeloMei ?? null,
    savedProfile,
    referenceDate,
    regimeOverride,
  });

  return {
    id: row.id_emp,
    razao: row.razao,
    fantasia: row.fantasia,
    cnpj: row.cnpj,
    crt: crtStr === "" ? 0 : Number(crtStr),
    crtRaw: crtStr,
    regimeId: regimePolicy.regimeId,
    regime: regimePolicy.regimeLabel,
    simplesNacional: regimePolicy.regimeId === "simples_nacional" || regimePolicy.regimeId === "simples_nacional_regular_ibscbs",
    regimePolicy,
    padraoCst: row.padrao_cst || null,
    padraoClassTrib: row.padrao_classtrib || null,
  };
}

export async function listNereusConfigTrib(connParams, companyId, { dataDir = getDataDir(), referenceDate } = {}) {
  const empId = normalizePositiveBigIntId(companyId, "Identificador da empresa");
  const sql = connectAnsg(connParams);
  try {
    return await sql.begin(async (tx) => {
      await tx`SET TRANSACTION READ ONLY`;

      const perfil = await readCompanyProfile(tx, empId, { dataDir, referenceDate });

      const rows = await tx`
        SELECT ct.id_config_trib::text AS id_config_trib,
               ct.descricao,
               ct.ativo,
               COALESCE(t.descricao, 'IBS/CBS') AS tributo_desc,
               COALESCE(TRIM(cb.cst), '') AS cst,
               COALESCE(cb.descricao, '') AS cst_desc,
               COALESCE(TRIM(cl.classtrib), '') AS classtrib,
               COALESCE(cl.nome_classtrib, '') AS nome_classtrib,
               COALESCE(cl.lc_214_25, '') AS lc_214_25,
               cl.p_red_ibs,
               cl.p_red_cbs,
               COUNT(DISTINCT d.id_ncm)::int AS qtd_ncm,
               COUNT(DISTINCT d.id_prod)::int AS qtd_prod,
               COUNT(DISTINCT d.id_tipo_dcto)::int AS qtd_tipo_dcto,
               COUNT(DISTINCT d.id_dcto)::int AS qtd_dcto
        FROM public.fs_config_trib ct
        JOIN public.fs_config_trib_emp ce ON ce.id_config_trib = ct.id_config_trib AND ce.id_emp = ${empId}
        LEFT JOIN public.tb_tributo t ON t.id_tributo = ct.id_tributo
        LEFT JOIN public.tb_cst_ibs_cbs cb ON cb.id_cst_ibs_cbs = ct.id_cst_ibs_cbs
        LEFT JOIN public.tb_classtrib cl ON cl.id_classtrib = ct.id_classtrib
        LEFT JOIN public.fs_config_trib_det d ON d.id_config_trib = ct.id_config_trib
        GROUP BY ct.id_config_trib, ct.descricao, ct.ativo, t.descricao,
                 cb.cst, cb.descricao, cl.classtrib, cl.nome_classtrib, cl.lc_214_25, cl.p_red_ibs, cl.p_red_cbs
        ORDER BY ct.ativo DESC, ct.id_config_trib ASC
      `;

      const [stats] = await tx`
        SELECT
          COUNT(*)::int AS total_ativos,
          COUNT(*) FILTER (WHERE p.id_ncm IS NOT NULL)::int AS com_ncm,
          COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.eq_prod_ean e WHERE e.id_prod = p.id_prod))::int AS com_ean,
          COUNT(*) FILTER (
            WHERE EXISTS (
              SELECT 1
              FROM public.fs_config_trib_det d
              JOIN public.fs_config_trib_emp ce ON ce.id_config_trib = d.id_config_trib AND ce.id_emp = ${empId}
              JOIN public.fs_config_trib ct ON ct.id_config_trib = d.id_config_trib AND COALESCE(ct.ativo, true) = true
              WHERE d.id_prod = p.id_prod OR (p.id_ncm IS NOT NULL AND d.id_ncm = p.id_ncm)
            )
          )::int AS cobertos_config_trib
        FROM public.eq_prod p
        JOIN public.eq_prod_com com ON com.id_prod = p.id_prod AND com.id_emp = ${empId}
        LEFT JOIN public.tb_tipo_situacao ts ON ts.id_tipo_situacao = com.id_tipo_situacao
        WHERE COALESCE(UPPER(ts.descricao), 'ATIVO') = 'ATIVO'
      `;

      const [gradeStats] = await tx`
        SELECT
          COUNT(*)::int AS total_linhas,
          COUNT(*) FILTER (WHERE a.id_cst_ibs_cbs IS NOT NULL AND a.id_classtrib IS NOT NULL)::int AS com_ibscbs
        FROM public.fs_grade_trib_aliq a
        JOIN public.fs_grade_trib_emp ge ON ge.id_grade_trib = a.id_grade_trib AND ge.id_emp = ${empId}
        WHERE COALESCE(UPPER(a.ativo), 'SIM') = 'SIM'
      `;

      const activeConfigs = rows.filter((r) => r.ativo !== false);

      return {
        total: activeConfigs.length,
        totalGeral: rows.length,
        perfilEmpresa: perfil,
        regimePolicy: perfil?.regimePolicy || null,
        resumo: {
          totalAtivos: Number(stats?.total_ativos || 0),
          comNcm: Number(stats?.com_ncm || 0),
          comEan: Number(stats?.com_ean || 0),
          cobertosConfigTrib: Number(stats?.cobertos_config_trib || 0),
          gradesLinhasAtivas: Number(gradeStats?.total_linhas || 0),
          gradesComIbsCbs: Number(gradeStats?.com_ibscbs || 0),
        },
        configuracoes: rows.map((x) => ({
          id: x.id_config_trib,
          descricao: x.descricao,
          ativo: x.ativo !== false,
          tributo: x.tributo_desc,
          cst: x.cst,
          cstDescricao: x.cst_desc,
          classtrib: x.classtrib,
          nomeClassTrib: x.nome_classtrib,
          lc214: x.lc_214_25 || "LC 214/2025",
          reducaoIbs: toNum(x.p_red_ibs),
          reducaoCbs: toNum(x.p_red_cbs),
          qtdNcm: Number(x.qtd_ncm || 0),
          qtdProd: Number(x.qtd_prod || 0),
          qtdTipoDcto: Number(x.qtd_tipo_dcto || 0),
          qtdDcto: Number(x.qtd_dcto || 0),
        })),
      };
    });
  } finally {
    await sql.end({ timeout: 3 }).catch(() => {});
  }
}

export async function generateNereusConfigTrib(
  connParams,
  {
    companyId,
    modo = "AMBOS",
    referenceDate = new Date().toISOString().slice(0, 10),
    regimeOverride = null,
    dryRun = true,
    atualizarGrades = false,
    validarComRfb = true,
    authorizedFingerprint = "",
    authorizedClusterId = "",
    dataDir = getDataDir(),
    fetchImpl = fetch,
    onProgress = null,
  } = {},
) {
  const emit = (percent, stage, detail = "") => {
    if (typeof onProgress === "function") {
      onProgress({ percent: Math.max(0, Math.min(100, Math.round(percent))), stage, detail });
    }
  };
  const empId = normalizePositiveBigIntId(companyId, "Identificador da empresa");
  const modeNorm = ["NCM", "PRODUTO", "AMBOS"].includes(String(modo || "").toUpperCase())
    ? String(modo).toUpperCase()
    : "AMBOS";
  const refDate = /^\d{4}-\d{2}-\d{2}$/.test(String(referenceDate || ""))
    ? String(referenceDate)
    : new Date().toISOString().slice(0, 10);

  if (!dryRun && !authorizedFingerprint) {
    throw new Error("Identidade da base ANSG autorizada (authorizedFingerprint) não informada.");
  }

  const sql = connectAnsg(connParams);
  try {
    emit(5, "Lendo regime da empresa e produtos do ANSG", "Consultando cg_emp, perfil fiscal, eq_prod, tb_ncm e tabelas IBS/CBS...");
    const snapshot = await sql.begin(async (tx) => {
      await tx`SET TRANSACTION READ ONLY`;
      const [perfil, cstRows, ctRows, prodsRows, existingConfigs] = await Promise.all([
        readCompanyProfile(tx, empId, { dataDir, referenceDate: refDate, regimeOverride }),
        tx`SELECT id_cst_ibs_cbs::text AS id_cst_ibs_cbs, TRIM(cst) AS cst, COALESCE(descricao, '') AS descricao FROM public.tb_cst_ibs_cbs`,
        tx`SELECT id_classtrib::text AS id_classtrib, TRIM(cst) AS cst, TRIM(classtrib) AS classtrib, COALESCE(nome_classtrib, '') AS nome_classtrib, COALESCE(lc_214_25, '') AS lc_214_25, p_red_ibs, p_red_cbs FROM public.tb_classtrib`,
        tx`
          SELECT p.id_prod::text AS id_prod,
                 COALESCE(TRIM(p.descricao), '') AS descricao,
                 p.id_ncm::text AS id_ncm,
                 COALESCE(TRIM(n.codigo), '') AS ncm_codigo,
                 COALESCE(UPPER(TRIM(n.valida)), 'SIM') AS ncm_valida,
                 COALESCE((SELECT e.ean13 FROM public.eq_prod_ean e WHERE e.id_prod = p.id_prod ORDER BY e.id_prod_ean ASC LIMIT 1), '') AS ean13,
                 com.id_grade_trib::text AS id_grade_trib,
                 COALESCE(
                   (SELECT COALESCE(TRIM(c1.codigo), TRIM(c2.codigo))
                    FROM public.fs_grade_trib_aliq a
                    LEFT JOIN public.tb_cst c1 ON c1.id_cst = a.id_cst
                    LEFT JOIN public.tb_cst c2 ON c2.id_cst = a.id_cst_csosn
                    WHERE a.id_grade_trib = com.id_grade_trib AND COALESCE(UPPER(a.ativo), 'SIM') = 'SIM'
                    ORDER BY a.id_grade_trib_aliq ASC LIMIT 1),
                   ''
                 ) AS cst_atual
          FROM public.eq_prod p
          JOIN public.eq_prod_com com ON com.id_prod = p.id_prod AND com.id_emp = ${empId}
          LEFT JOIN public.tb_tipo_situacao ts ON ts.id_tipo_situacao = com.id_tipo_situacao
          LEFT JOIN public.tb_ncm n ON n.id_ncm = p.id_ncm
          WHERE COALESCE(UPPER(ts.descricao), 'ATIVO') = 'ATIVO'
          ORDER BY p.id_prod ASC
        `,
        tx`
          SELECT ct.id_config_trib::text AS id_config_trib,
                 ct.id_cst_ibs_cbs::text AS id_cst_ibs_cbs,
                 ct.id_classtrib::text AS id_classtrib,
                 COALESCE(ct.ativo, true) AS ativo
          FROM public.fs_config_trib ct
          JOIN public.fs_config_trib_emp ce ON ce.id_config_trib = ct.id_config_trib AND ce.id_emp = ${empId}
        `,
      ]);
      return { perfil, cstRows, ctRows, prodsRows, existingConfigs };
    });

    if (!snapshot.perfil) {
      throw new Error(`Empresa ${empId} não encontrada em public.cg_emp.`);
    }

    const regimePolicy = snapshot.perfil.regimePolicy;
    // Proteção legal por regime: MEI e Simples Nacional pelo DAS não destacam alíquotas regulares nas grades
    const efetivoAtualizarGrades = Boolean(atualizarGrades && regimePolicy.permiteAtualizarGrades);
    const efetivoValidarRfb = Boolean(validarComRfb && regimePolicy.usaValidacaoNcmRfb);

    const mapaCst = new Map(snapshot.cstRows.map((r) => [r.cst, r]));
    const mapaCt = new Map(snapshot.ctRows.map((r) => [r.classtrib, r]));
    const existingByPair = new Map(
      snapshot.existingConfigs.map((c) => [`${c.id_cst_ibs_cbs}|${c.id_classtrib}`, c.id_config_trib]),
    );

    // Etapa 1.5: Validação obrigatória de NCM contra tabela oficial (Siscomex/Classif)
    emit(10, "Validando NCMs contra a tabela oficial Siscomex/Classif", "Verificando vigência e integridade dos NCMs antes de IBS/CBS...");
    let officialNcmByCode = null;
    try {
      const ncmSt = await getNcmStatus(dataDir);
      if (!ncmSt.available) {
        await syncOfficialNcm(dataDir, fetchImpl).catch(() => {});
      }
      const loadedNcm = await loadLocalNcm(dataDir);
      officialNcmByCode = new Map(loadedNcm.catalog.entries.map((e) => [e.code, e]));
    } catch {
      officialNcmByCode = null;
    }

    if (!officialNcmByCode) {
      throw new Error(
        "Tabela oficial NCM (Siscomex/Classif) indisponível. Atualize a tabela oficial NCM antes de gerar ou gravar regras de IBS/CBS.",
      );
    }

    const eligibleProds = [];
    const bloqueadosPorNcmAmostra = [];
    let bloqueadosPorNcmCount = 0;
    const gradesComNcmBloqueado = new Set();

    for (const row of snapshot.prodsRows) {
      const rawNcm = String(row.ncm_codigo || "").trim();
      const normNcm = normalizeNcm(rawNcm);
      const isZero = !normNcm || /^0+$/.test(normNcm);
      const official = !isZero ? officialNcmByCode.get(normNcm) ?? null : null;
      const validOnDate = Boolean(official && official.validFrom <= refDate && official.validTo >= refDate);
      const validInErp = String(row.ncm_valida || "SIM").toUpperCase() !== "NAO";

      if (!rawNcm || isZero || !official || !validOnDate || !validInErp) {
        bloqueadosPorNcmCount += 1;
        if (row.id_grade_trib) gradesComNcmBloqueado.add(String(row.id_grade_trib));
        if (bloqueadosPorNcmAmostra.length < 30) {
          bloqueadosPorNcmAmostra.push({
            idProd: row.id_prod,
            descricao: row.descricao,
            ean: row.ean13 || "",
            ncm: rawNcm,
            motivo: !rawNcm
              ? "NCM ausente no ANSG"
              : isZero
                ? "NCM zerado ou formato inválido"
                : !official
                  ? `NCM ${normNcm} inexistente na tabela oficial vigente`
                  : !validOnDate
                    ? `NCM ${normNcm} fora da vigência (${official.validFrom} a ${official.validTo})`
                    : `NCM ${normNcm} inativo no cadastro do ANSG`,
          });
        }
        continue;
      }
      eligibleProds.push(row);
    }

    // Etapa 2: validar NCMs candidatos contra a calculadora oficial RFB local (quando aplicável ao regime)
    const candidatePairsMap = new Map();
    if (efetivoValidarRfb) {
      for (const row of eligibleProds) {
        const n = String(row.ncm_codigo || "").replace(/\D/g, "");
        if (n.length !== 8) continue;
        for (const rule of NCM_CANDIDATE_RULES) {
          if (rule.re.test(n)) {
            const key = `${n}|${rule.classtrib}`;
            if (!candidatePairsMap.has(key)) {
              candidatePairsMap.set(key, { ncm: n, classtrib: rule.classtrib });
            }
          }
        }
      }
    }
    const { results: rfbValidation, rfbOnline } = efetivoValidarRfb
      ? await validatePairsWithOfficialRfb(
          [...candidatePairsMap.values()],
          refDate,
          fetchImpl,
          (done, total) => {
            const pct = dryRun ? 15 + (done / Math.max(1, total)) * 65 : 12 + (done / Math.max(1, total)) * 33;
            emit(pct, "Validando NCMs na Calculadora Oficial RFB", `${done} de ${total} pares NCM/cClassTrib verificados`);
          },
        )
      : { results: new Map(), rfbOnline: false };

    emit(
      dryRun ? 85 : 48,
      `Aplicando regras do regime: ${regimePolicy.regimeLabel}`,
      `${snapshot.prodsRows.length.toLocaleString("pt-BR")} produtos ativos (${regimePolicy.estrategiaLabel})`,
    );

    // Etapa 3: agrupar somente produtos com NCM VALIDADO por regra IBS/CBS segundo o regime tributário da empresa
    const grupos = new Map();
    const gradeRuleVotes = new Map();

    for (const row of eligibleProds) {
      const sug = resolveRuleForProduct({
        ncm: row.ncm_codigo,
        cstAtual: row.cst_atual,
        perfil: snapshot.perfil,
        regimePolicy,
        mapaCst,
        mapaCt,
        rfbValidation,
        rfbOnline,
      });
      if (!sug) continue;
      const key = `${sug.idCstIbsCbs}|${sug.idClassTrib}`;
      if (!grupos.has(key)) {
        grupos.set(key, {
          key,
          idCst: sug.idCstIbsCbs,
          idCt: sug.idClassTrib,
          cst: sug.cst,
          cstDescricao: sug.cstDescricao,
          classtrib: sug.classtrib,
          nomeClassTrib: sug.nomeClassTrib,
          lc214: sug.lc214,
          descricao: sug.descricao,
          reducaoIbs: sug.reducaoIbs,
          reducaoCbs: sug.reducaoCbs,
          motivo: sug.motivo,
          validadoRfb: sug.validadoRfb,
          prodIds: [],
          ncmIds: new Set(),
          amostra: [],
        });
      }
      const g = grupos.get(key);
      g.prodIds.push(row.id_prod);
      if (row.id_ncm) g.ncmIds.add(row.id_ncm);
      if (g.amostra.length < 6) {
        g.amostra.push({
          idProd: row.id_prod,
          descricao: row.descricao,
          ean: row.ean13 || "",
          ncm: row.ncm_codigo || "",
          cstAtual: row.cst_atual || "",
        });
      }
      if (row.id_grade_trib) {
        if (!gradeRuleVotes.has(row.id_grade_trib)) gradeRuleVotes.set(row.id_grade_trib, new Map());
        const votes = gradeRuleVotes.get(row.id_grade_trib);
        votes.set(key, (votes.get(key) || 0) + 1);
      }
    }

    const activeTargetKeys = new Set(grupos.keys());
    const incompatibleActiveConfigs = snapshot.existingConfigs.filter(
      (c) => c.ativo && !activeTargetKeys.has(`${c.id_cst_ibs_cbs}|${c.id_classtrib}`),
    );

    if (dryRun) {
      let configsCriadas = 0;
      let configsReutilizadas = 0;
      let detalhesProdInseridos = 0;
      let detalhesNcmInseridos = 0;
      const resumoRegras = [];

      for (const g of grupos.values()) {
        const existingId = existingByPair.get(g.key) || null;
        if (existingId) configsReutilizadas += 1;
        else configsCriadas += 1;

        if (modeNorm === "PRODUTO" || modeNorm === "AMBOS") detalhesProdInseridos += g.prodIds.length;
        if (modeNorm === "NCM" || modeNorm === "AMBOS") detalhesNcmInseridos += g.ncmIds.size;

        resumoRegras.push({
          idConfigTrib: existingId,
          cst: g.cst,
          cstDescricao: g.cstDescricao,
          classtrib: g.classtrib,
          nomeClassTrib: g.nomeClassTrib,
          lc214: g.lc214,
          descricao: g.descricao,
          reducaoIbs: g.reducaoIbs,
          reducaoCbs: g.reducaoCbs,
          motivo: g.motivo,
          validadoRfb: g.validadoRfb,
          qtdProdutos: g.prodIds.length,
          qtdNcms: g.ncmIds.size,
          amostra: g.amostra,
        });
      }

      resumoRegras.sort((a, b) => b.qtdProdutos - a.qtdProdutos);
      const configsDesativadas = incompatibleActiveConfigs.length;
      emit(
        100,
        "Simulação concluída",
        `${regimePolicy.regimeLabel}: ${configsCriadas} a criar, ${configsReutilizadas} a reutilizar${configsDesativadas ? `, ${configsDesativadas} incompatível(is) a desativar` : ""}`,
      );

      return {
        ok: true,
        simulacao: true,
        modo: modeNorm,
        referenceDate: refDate,
        regimePolicy,
        rfbValidacaoAtiva: rfbOnline,
        paresValidadosRfb: rfbValidation.size,
        totalProdutosAtivos: snapshot.prodsRows.length,
        produtosElegiveisIbsCbs: eligibleProds.length,
        bloqueadosPorNcmCount,
        bloqueadosPorNcmAmostra,
        perfilEmpresa: snapshot.perfil,
        configsCriadas,
        configsReutilizadas,
        configsDesativadas,
        detalhesProdInseridos,
        detalhesNcmInseridos,
        gradesAtualizadas: efetivoAtualizarGrades ? [...gradeRuleVotes.keys()].filter((gid) => !gradesComNcmBloqueado.has(String(gid)) && gradeRuleVotes.get(gid).size === 1).length : 0,
        cenariosGradeAtualizados: 0,
        resumoRegras,
        mensagem: `Simulação (${regimePolicy.regimeLabel} · ${refDate.slice(0, 4)}): ${configsCriadas} configuração(ões) a criar, ${configsReutilizadas} a reutilizar${configsDesativadas ? `, ${configsDesativadas} de outro regime a desativar` : ""}, ${detalhesNcmInseridos} NCM(s) e ${detalhesProdInseridos} produto(s) elegíveis${bloqueadosPorNcmCount > 0 ? ` (${bloqueadosPorNcmCount} bloqueado(s) por NCM inválido/ausente — corrija em Correção de NCM)` : ""}.`,
      };
    }

    // Etapa 4 (gravação real em transação única)
    return await sql.begin(async (tx) => {
      await tx`SET LOCAL application_name = 'ANSETUP'`;

      const [idRow] = await tx`
        SELECT d.oid::text AS db_oid,
               current_database() AS database,
               (SELECT system_identifier::text FROM pg_control_system()) AS cluster_id
        FROM pg_database d WHERE d.datname = current_database()
      `;
      const liveFingerprint = `${connParams.host}:${Number(connParams.port) || 5432}/${idRow.database}:${idRow.db_oid}`;
      const liveCluster = String(idRow.cluster_id || "");
      if (liveFingerprint !== authorizedFingerprint) {
        throw new Error(`Proteção de destino: banco conectado (${liveFingerprint}) difere da base autorizada (${authorizedFingerprint}).`);
      }
      if (authorizedClusterId && liveCluster !== authorizedClusterId) {
        throw new Error(`Proteção de cluster: cluster conectado (${liveCluster}) difere do cluster autorizado (${authorizedClusterId}).`);
      }

      // Desativa configurações ativas de regimes anteriores incompatíveis (preserva histórico sem apagar dados)
      let configsDesativadas = 0;
      if (incompatibleActiveConfigs.length > 0) {
        const idsToDeactivate = incompatibleActiveConfigs.map((c) => c.id_config_trib);
        const deact = await tx`
          UPDATE public.fs_config_trib
          SET ativo = false
          WHERE id_config_trib = ANY(${idsToDeactivate}::bigint[])
            AND COALESCE(ativo, true) = true
        `;
        configsDesativadas = deact.count || 0;
      }

      let configsCriadas = 0;
      let configsReutilizadas = 0;
      let detalhesProdInseridos = 0;
      let detalhesNcmInseridos = 0;
      const resumoRegras = [];
      const groupList = [...grupos.values()];
      const totalGroups = Math.max(1, groupList.length);
      let groupIdx = 0;

      emit(52, `Gravando regras do regime ${regimePolicy.regimeLabel}`, `Preparando ${groupList.length} regra(s) em fs_config_trib...`);

      for (const g of groupList) {
        groupIdx += 1;
        const ruleEndPct = efetivoAtualizarGrades ? 76 : 95;
        const pct = 52 + ((groupIdx - 1) / totalGroups) * (ruleEndPct - 52);
        emit(
          pct,
          `Gravando regra ${groupIdx} de ${groupList.length} em fs_config_trib`,
          `CST ${g.cst} / cClassTrib ${g.classtrib} (${g.prodIds.length.toLocaleString("pt-BR")} produtos · ${g.ncmIds.size} NCMs)`,
        );

        const [ex] = await tx`
          SELECT ct.id_config_trib::text AS id_config_trib
          FROM public.fs_config_trib ct
          JOIN public.fs_config_trib_emp ce ON ce.id_config_trib = ct.id_config_trib AND ce.id_emp = ${empId}
          WHERE ct.id_cst_ibs_cbs = ${g.idCst} AND ct.id_classtrib = ${g.idCt}
          LIMIT 1
        `;

        let idConfigTrib;
        if (ex) {
          idConfigTrib = ex.id_config_trib;
          configsReutilizadas += 1;
          await tx`
            UPDATE public.fs_config_trib
            SET ativo = true, descricao = ${g.descricao}
            WHERE id_config_trib = ${idConfigTrib}
          `;
        } else {
          const [ins] = await tx`
            INSERT INTO public.fs_config_trib
              (id_config_trib, descricao, ativo, id_tributo, id_cst_ibs_cbs, id_classtrib)
            VALUES
              (nextval('public.g_id_config_trib'), ${g.descricao}, true, 1, ${g.idCst}, ${g.idCt})
            RETURNING id_config_trib::text AS id_config_trib
          `;
          idConfigTrib = ins.id_config_trib;
          configsCriadas += 1;

          await tx`
            INSERT INTO public.fs_config_trib_emp (id_config_trib_emp, id_config_trib, id_emp)
            VALUES (nextval('public.g_id_config_trib_emp'), ${idConfigTrib}, ${empId})
          `;
        }

        if (modeNorm === "PRODUTO" || modeNorm === "AMBOS") {
          const insProd = await tx`
            INSERT INTO public.fs_config_trib_det (id_config_trib_det, id_config_trib, id_prod)
            SELECT nextval('public.g_id_config_trib_det'), ${idConfigTrib}::bigint, u.id_prod
            FROM unnest(${g.prodIds}::bigint[]) AS u(id_prod)
            WHERE NOT EXISTS (
              SELECT 1 FROM public.fs_config_trib_det d
              WHERE d.id_config_trib = ${idConfigTrib}::bigint AND d.id_prod = u.id_prod
            )
          `;
          detalhesProdInseridos += insProd.count || 0;
        }

        if (modeNorm === "NCM" || modeNorm === "AMBOS") {
          const ncmArr = [...g.ncmIds];
          if (ncmArr.length > 0) {
            const insNcm = await tx`
              INSERT INTO public.fs_config_trib_det (id_config_trib_det, id_config_trib, id_ncm)
              SELECT nextval('public.g_id_config_trib_det'), ${idConfigTrib}::bigint, u.id_ncm
              FROM unnest(${ncmArr}::bigint[]) AS u(id_ncm)
              WHERE NOT EXISTS (
                SELECT 1 FROM public.fs_config_trib_det d
                WHERE d.id_config_trib = ${idConfigTrib}::bigint AND d.id_ncm = u.id_ncm
              )
            `;
            detalhesNcmInseridos += insNcm.count || 0;
          }
        }

        resumoRegras.push({
          idConfigTrib,
          cst: g.cst,
          cstDescricao: g.cstDescricao,
          classtrib: g.classtrib,
          nomeClassTrib: g.nomeClassTrib,
          lc214: g.lc214,
          descricao: g.descricao,
          reducaoIbs: g.reducaoIbs,
          reducaoCbs: g.reducaoCbs,
          motivo: g.motivo,
          validadoRfb: g.validadoRfb,
          qtdProdutos: g.prodIds.length,
          qtdNcms: g.ncmIds.size,
          amostra: g.amostra,
        });
      }

      let gradesAtualizadas = 0;
      let cenariosGradeAtualizados = 0;
      if (efetivoAtualizarGrades) {
        const gradeEntries = [...gradeRuleVotes.entries()];
        const totalGrades = Math.max(1, gradeEntries.length);
        let gradeIdx = 0;
        emit(78, "Atualizando grades tributárias (fs_grade_trib_aliq)", `0 de ${gradeEntries.length} grades verificadas`);
        for (const [idGrade, votes] of gradeEntries) {
          gradeIdx += 1;
          if (gradeIdx === 1 || gradeIdx % 25 === 0 || gradeIdx === gradeEntries.length) {
            const pct = 78 + (gradeIdx / totalGrades) * 18;
            emit(
              pct,
              "Atualizando grades tributárias (fs_grade_trib_aliq)",
              `${gradeIdx} de ${gradeEntries.length} grades (${gradesAtualizadas} atualizadas)`,
            );
          }

          // Proteção de grade compartilhada: bloqueia grade com produtos de NCM inválido ou regras heterogêneas
          if (gradesComNcmBloqueado.has(String(idGrade)) || votes.size > 1) continue;

          const [empCountRow] = await tx`
            SELECT COUNT(DISTINCT id_emp)::int AS qtd_emps
            FROM public.fs_grade_trib_emp
            WHERE id_grade_trib = ${idGrade}
          `;
          if (Number(empCountRow?.qtd_emps || 0) > 1) continue;

          const topEntry = [...votes.entries()].sort((a, b) => b[1] - a[1])[0];
          if (!topEntry) continue;
          const [idCst, idCt] = topEntry[0].split("|");
          const upd = await tx`
            UPDATE public.fs_grade_trib_aliq
            SET id_cst_ibs_cbs = ${idCst}::bigint,
                id_classtrib = ${idCt}::bigint
            WHERE id_grade_trib = ${idGrade}::bigint
              AND COALESCE(UPPER(ativo), 'SIM') = 'SIM'
              AND (id_cst_ibs_cbs IS NULL OR id_classtrib IS NULL)
          `;
          if (upd.count > 0) {
            gradesAtualizadas += 1;
            cenariosGradeAtualizados += upd.count;
          }
        }

        await tx`
          UPDATE public.eq_prod_com
          SET pendente_ibscbs = 'NAO', dt_hr_ult_alteracao = NOW()
          WHERE id_emp = ${empId} AND COALESCE(UPPER(pendente_ibscbs), 'NAO') = 'SIM'
        `;
      }

      resumoRegras.sort((a, b) => b.qtdProdutos - a.qtdProdutos);
      emit(98, "Confirmando transação (COMMIT) no PostgreSQL", "Finalizando gravação no banco ANSG...");

      return {
        ok: true,
        simulacao: false,
        modo: modeNorm,
        referenceDate: refDate,
        regimePolicy,
        rfbValidacaoAtiva: rfbOnline,
        paresValidadosRfb: rfbValidation.size,
        totalProdutosAtivos: snapshot.prodsRows.length,
        produtosElegiveisIbsCbs: eligibleProds.length,
        bloqueadosPorNcmCount,
        bloqueadosPorNcmAmostra,
        perfilEmpresa: snapshot.perfil,
        configsCriadas,
        configsReutilizadas,
        configsDesativadas,
        detalhesProdInseridos,
        detalhesNcmInseridos,
        gradesAtualizadas,
        cenariosGradeAtualizados,
        resumoRegras,
        mensagem: `Regras gravadas conforme regime ${regimePolicy.regimeLabel} (${refDate.slice(0, 4)}): ${configsCriadas} criada(s), ${configsReutilizadas} reutilizada(s)${configsDesativadas ? `, ${configsDesativadas} de outro regime desativada(s)` : ""}, ${detalhesNcmInseridos} NCM(s) e ${detalhesProdInseridos} produto(s)${efetivoAtualizarGrades ? ` (${gradesAtualizadas} grades atualizadas)` : ""}${bloqueadosPorNcmCount > 0 ? `. ${bloqueadosPorNcmCount} produto(s) bloqueado(s) por NCM inválido não receberam IBS/CBS.` : "."}`,
      };
    });
  } finally {
    await sql.end({ timeout: 3 }).catch(() => {});
  }
}

export function startNereusConfigTribJob(connParams, options, onDone = null) {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [id, item] of activeJobs.entries()) {
    if (item.finishedAtMs && item.finishedAtMs < cutoff) activeJobs.delete(id);
  }

  const jobId = randomUUID();
  const startedAtMs = Date.now();
  const job = {
    jobId,
    status: "running",
    dryRun: options?.dryRun !== false,
    modo: String(options?.modo || "AMBOS").toUpperCase(),
    percent: 2,
    stage: options?.dryRun !== false ? "Iniciando simulação por regime..." : "Iniciando gravação por regime no ANSG...",
    detail: "Conectando ao banco PostgreSQL...",
    startedAt: new Date(startedAtMs).toISOString(),
    startedAtMs,
    finishedAt: null,
    finishedAtMs: null,
    result: null,
    error: null,
  };
  activeJobs.set(jobId, job);

  void generateNereusConfigTrib(connParams, {
    ...options,
    onProgress: ({ percent, stage, detail }) => {
      job.percent = percent;
      job.stage = stage;
      job.detail = detail;
    },
  })
    .then(async (res) => {
      job.status = "completed";
      job.percent = 100;
      job.stage = res.simulacao ? "Simulação concluída" : "Gravação concluída no banco ANSG";
      job.detail = res.mensagem;
      job.result = res;
      job.finishedAtMs = Date.now();
      job.finishedAt = new Date(job.finishedAtMs).toISOString();
      if (typeof onDone === "function") await onDone(null, res);
    })
    .catch(async (err) => {
      job.status = "failed";
      job.stage = "Operação interrompida com erro";
      job.detail = err instanceof Error ? err.message : "Erro ao processar regras IBS/CBS.";
      job.error = job.detail;
      job.finishedAtMs = Date.now();
      job.finishedAt = new Date(job.finishedAtMs).toISOString();
      if (typeof onDone === "function") await onDone(err, null);
    });

  return getNereusConfigTribJob(jobId);
}

export function getNereusConfigTribJob(jobId) {
  const job = activeJobs.get(jobId);
  if (!job) return null;
  const elapsedMs = (job.finishedAtMs ?? Date.now()) - job.startedAtMs;
  return {
    jobId: job.jobId,
    status: job.status,
    dryRun: job.dryRun,
    modo: job.modo,
    percent: job.percent,
    stage: job.stage,
    detail: job.detail,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    elapsedMs,
    result: job.result,
    error: job.error,
  };
}
