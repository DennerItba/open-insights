import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import postgres from "postgres";

import { getDataDir } from "./store.mjs";
import { resolveFiscalRegime, validateFiscalConfirmation } from "./fiscal-regime.mjs";
import { normalizePositiveBigIntId } from "./ids.mjs";

export const BRASILAPI_CNPJ_URL = "https://brasilapi.com.br/api/cnpj/v1";
export const IBGE_CNAE_SUBCLASSES_URL = "https://servicodados.ibge.gov.br/api/v2/cnae/subclasses";

export function normalizeCnpj(raw) {
  return String(raw || "").replace(/\D/g, "");
}

export function formatCnpj(raw) {
  const digits = normalizeCnpj(raw);
  if (digits.length !== 14) return digits;
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12, 14)}`;
}

export function normalizeCnae(raw) {
  return String(raw || "").replace(/\D/g, "");
}

export function formatCnae(raw) {
  const d = normalizeCnae(raw);
  if (d.length !== 7) return d;
  return `${d.slice(0, 4)}-${d.slice(4, 5)}/${d.slice(5, 7)}`;
}

async function atomicWriteJson(filePath, data) {
  const dir = join(filePath, "..");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(data, null, 2), { flag: "wx", mode: 0o600, encoding: "utf8" });
    await rename(tmp, filePath);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}

export function interpretCrt(crt, opcaoSimples, opcaoMei) {
  const c = String(crt ?? "").trim();
  if (c === "4" || opcaoMei === true) {
    return {
      codigo: "MEI",
      descricao: "Microempreendedor Individual (MEI)",
      origem: "Receita Federal (CNPJ)",
    };
  }
  if (c === "1" || c === "0" || (!c && opcaoSimples === true)) {
    return {
      codigo: "SIMPLES_NACIONAL",
      descricao: c === "0" ? "Simples Nacional (CRT 0 — Nereus)" : "Simples Nacional (CRT 1)",
      origem: c === "1" ? "ANSG (CRT 1)" : c === "0" ? (opcaoSimples === true ? "ANSG (CRT 0) · Confirmado RFB" : "ANSG (CRT 0 — Nereus)") : "Receita Federal (Optante Simples Nacional)",
    };
  }
  if (c === "2") {
    return {
      codigo: "SIMPLES_EXCESSO",
      descricao: "Simples Nacional — Excesso de Sublimite de Receita Bruta (CRT 2)",
      origem: "ANSG (CRT 2)",
    };
  }
  if (c === "3") {
    return {
      codigo: "REGIME_NORMAL",
      descricao: "Regime Normal — Lucro Presumido ou Lucro Real (CRT 3)",
      origem: "ANSG (CRT 3)",
    };
  }
  if (opcaoSimples === false) {
    return {
      codigo: "REGIME_NORMAL",
      descricao: "Regime Normal — Não optante pelo Simples Nacional (confirmar Lucro Real/Presumido)",
      origem: "Receita Federal (CNPJ)",
    };
  }
  return {
    codigo: "NAO_CONFIRMADO",
    descricao: `Regime tributário não confirmado automaticamente (CRT ANSG="${c || "vazio"}")`,
    origem: "ANSG / Receita Federal",
  };
}

export async function readAnsgCompanyBase(connParams) {
  const sql = postgres({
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

  const empId = normalizePositiveBigIntId(connParams.companyId, "Identificador da empresa");
  try {
    return await sql.begin(async (tx) => {
      await tx`SET TRANSACTION READ ONLY`;
      const [emp] = await tx`
        SELECT id_emp::text AS id, COALESCE(fantasia, '') AS fantasia, COALESCE(cnpj, '') AS cnpj,
               COALESCE(crt::text, '') AS crt, COALESCE(id_cnae::text, '') AS id_cnae,
               COALESCE(id_municipio::text, '') AS id_municipio
        FROM public.cg_emp
        WHERE id_emp = ${empId}
        LIMIT 1
      `;
      if (!emp) {
        throw new Error(`Empresa ${empId} não encontrada em public.cg_emp.`);
      }
      return {
        companyId: emp.id,
        fantasia: String(emp.fantasia || "").trim(),
        cnpj: normalizeCnpj(emp.cnpj),
        crtAnsg: String(emp.crt || "").trim(),
        idCnaeAnsg: String(emp.id_cnae || "").trim(),
        idMunicipioAnsg: String(emp.id_municipio || "").trim(),
      };
    });
  } finally {
    await sql.end({ timeout: 3 }).catch(() => {});
  }
}

export async function fetchOfficialCnpjData(cnpjRaw, { fetchImpl = fetch } = {}) {
  const cnpj = normalizeCnpj(cnpjRaw);
  if (cnpj.length !== 14) {
    throw new Error(`CNPJ inválido para consulta oficial: "${cnpjRaw}".`);
  }
  const url = `${BRASILAPI_CNPJ_URL}/${cnpj}`;
  const res = await fetchImpl(url, {
    headers: { accept: "application/json", "user-agent": "WDTECH-Fiscal-Manager/1.0.0" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    throw new Error(`Consulta oficial CNPJ retornou HTTP ${res.status}.`);
  }
  const data = await res.json();
  const cnaePrincipal = data.cnae_fiscal
    ? {
        codigo: normalizeCnae(data.cnae_fiscal),
        codigoFormatado: formatCnae(data.cnae_fiscal),
        descricao: String(data.cnae_fiscal_descricao || "").trim(),
      }
    : null;
  const cnaesSecundarios = Array.isArray(data.cnaes_secundarios)
    ? data.cnaes_secundarios
        .filter((c) => c && c.codigo && Number(c.codigo) > 0)
        .map((c) => ({
          codigo: normalizeCnae(c.codigo),
          codigoFormatado: formatCnae(c.codigo),
          descricao: String(c.descricao || "").trim(),
        }))
    : [];

  return {
    fonte: "Receita Federal do Brasil (via BrasilAPI CNPJ v1)",
    urlOficial: url,
    consultadoEm: new Date().toISOString(),
    cnpj,
    cnpjFormatado: formatCnpj(cnpj),
    razaoSocial: String(data.razao_social || "").trim(),
    nomeFantasia: String(data.nome_fantasia || "").trim(),
    situacaoCadastral: String(data.descricao_situacao_cadastral || "").trim(),
    uf: String(data.uf || "").trim().toUpperCase(),
    municipio: String(data.municipio || "").trim(),
    codigoMunicipioIbge: data.codigo_municipio_ibge ? String(data.codigo_municipio_ibge) : "",
    porte: String(data.porte || "").trim(),
    opcaoPeloSimples: data.opcao_pelo_simples ?? null,
    opcaoPeloMei: data.opcao_pelo_mei ?? null,
    regimeTributarioHistorico: Array.isArray(data.regime_tributario) ? data.regime_tributario : [],
    cnaePrincipal,
    cnaesSecundarios,
  };
}

export async function loadSavedCompanyProfile(companyId, dataDir = getDataDir()) {
  const filePath = join(dataDir, `company-profile-${String(companyId || "1")}.json`);
  try {
    const raw = await readFile(filePath, "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// Configuração mínima local, separada por CNPJ; nunca reutilizar confirmação de outra empresa.
async function loadRegimeConfirmations(cnpj, dataDir) {
  if (!/^\d{14}$/.test(cnpj)) return [];
  try {
    const rows = JSON.parse(await readFile(join(dataDir, `fiscal-regime-${cnpj}.json`), "utf8"));
    return Array.isArray(rows) ? rows : [];
  } catch { return []; }
}

export async function getCompanyFiscalContext(connParams, { dataDir = getDataDir(), referenceDate = new Date().toISOString().slice(0,10) } = {}) {
  const base = await readAnsgCompanyBase(connParams);
  const stored = await loadSavedCompanyProfile(base.companyId, dataDir);
  const profile = stored?.cnpj === base.cnpj && stored?.crtAnsg === base.crtAnsg ? stored : null;
  const confirmations = await loadRegimeConfirmations(base.cnpj, dataDir);
  const confirmation = confirmations.findLast(c => c.validFrom <= referenceDate && referenceDate <= c.validTo && c.crt === base.crtAnsg);
  return {
    ...(profile || { companyId: base.companyId, cnpj: base.cnpj, cnpjFormatado: formatCnpj(base.cnpj),
      razaoSocial: base.fantasia, nomeFantasia: base.fantasia, crtAnsg: base.crtAnsg, uf: "", municipio: "",
      situacaoCadastral: "Não consultada", codigoMunicipioIbge: "", cnaePrincipal: null, cnaesSecundarios: [],
      opcaoPeloSimples: null, opcaoPeloMei: null, fonteCnpj: null, fonteIbgeCnae: null, updatedAt: null, avisoSincronizacao: null,
      regimeTributario: interpretCrt(base.crtAnsg, null, null) }),
    fiscalContext: resolveFiscalRegime(base, confirmation, referenceDate),
    regimeConfirmations: confirmations,
  };
}
export async function confirmCompanyFiscalRegime(connParams, input, { dataDir = getDataDir(), actor } = {}) {
  const base = await readAnsgCompanyBase(connParams);
  const confirmation = validateFiscalConfirmation(base, input);
  const old = await loadRegimeConfirmations(base.cnpj, dataDir);
  // Não permitir períodos sobrepostos de regimes diferentes sem confirmação explícita da substituição.
  const overlap = old.filter(c => c.crt === confirmation.crt && c.validFrom <= confirmation.validTo && confirmation.validFrom <= c.validTo);
  if (overlap.some(c => c.validFrom !== confirmation.validFrom || c.validTo !== confirmation.validTo)) {
    throw new Error("Período sobreposto: informe um período não conflitante ou o mesmo intervalo para corrigir a opção.");
  }
  const rows = old.filter(c => !(c.crt === confirmation.crt && c.validFrom === confirmation.validFrom && c.validTo === confirmation.validTo));
  rows.push({ ...confirmation, actor: String(actor || ""), confirmedAt: new Date().toISOString() });
  await atomicWriteJson(join(dataDir, `fiscal-regime-${base.cnpj}.json`), rows);
  return getCompanyFiscalContext(connParams, { dataDir, referenceDate: confirmation.validFrom });
}

export async function syncCompanyFiscalProfile(connParams, { dataDir = getDataDir(), fetchImpl = fetch } = {}) {
  const ansgBase = await readAnsgCompanyBase(connParams);
  let rfb = null;
  let rfbError = null;

  if (ansgBase.cnpj.length === 14) {
    try {
      rfb = await fetchOfficialCnpjData(ansgBase.cnpj, { fetchImpl });
    } catch (err) {
      rfbError = err instanceof Error ? err.message : "Fonte oficial CNPJ temporariamente indisponível.";
    }
  } else {
    rfbError = "CNPJ não preenchido ou incompleto no cadastro da empresa no ANSG.";
  }

  const regime = interpretCrt(ansgBase.crtAnsg, rfb?.opcaoPeloSimples ?? null, rfb?.opcaoPeloMei ?? null);

  // Enriquecer CNAEs com descrições oficiais IBGE quando disponível
  let ibgeCatalog = null;
  try {
    ibgeCatalog = await ensureIbgeCnaeCatalog({ dataDir, fetchImpl });
  } catch {
    // Segue com descrições da Receita Federal
  }
  const ibgeByCode = ibgeCatalog ? new Map(ibgeCatalog.items.map((i) => [i.codigo, i])) : null;

  const enrichCnae = (item) => {
    if (!item) return null;
    const ibge = ibgeByCode?.get(item.codigo);
    return {
      ...item,
      descricaoOficialIbge: ibge?.descricao || item.descricao,
      secao: ibge?.secao || null,
      divisao: ibge?.divisao || null,
      grupo: ibge?.grupo || null,
      classe: ibge?.classe || null,
    };
  };

  const profile = {
    schemaVersion: 1,
    companyId: ansgBase.companyId,
    updatedAt: new Date().toISOString(),
    cnpj: ansgBase.cnpj,
    cnpjFormatado: formatCnpj(ansgBase.cnpj),
    razaoSocial: rfb?.razaoSocial || ansgBase.fantasia,
    nomeFantasia: rfb?.nomeFantasia || ansgBase.fantasia,
    situacaoCadastral: rfb?.situacaoCadastral || "Não consultada",
    uf: rfb?.uf || "",
    municipio: rfb?.municipio || "",
    codigoMunicipioIbge: rfb?.codigoMunicipioIbge || "",
    crtAnsg: ansgBase.crtAnsg,
    opcaoPeloSimples: rfb?.opcaoPeloSimples ?? null,
    opcaoPeloMei: rfb?.opcaoPeloMei ?? null,
    regimeTributario: regime,
    cnaePrincipal: enrichCnae(rfb?.cnaePrincipal || null),
    cnaesSecundarios: (rfb?.cnaesSecundarios || []).map(enrichCnae).filter(Boolean),
    fonteCnpj: rfb?.fonte || null,
    fonteIbgeCnae: ibgeCatalog ? "IBGE — Classificação Nacional de Atividades Econômicas (CNAE 2.3)" : null,
    avisoSincronizacao: rfbError,
  };

  const filePath = join(dataDir, `company-profile-${ansgBase.companyId}.json`);
  await atomicWriteJson(filePath, profile);
  return profile;
}

export async function ensureIbgeCnaeCatalog({ dataDir = getDataDir(), fetchImpl = fetch, forceRefresh = false } = {}) {
  const filePath = join(dataDir, "cnae-ibge-catalog.json");
  if (!forceRefresh) {
    try {
      const cached = JSON.parse(await readFile(filePath, "utf8"));
      if (Array.isArray(cached.items) && cached.items.length > 500) {
        return cached;
      }
    } catch {
      // Ainda não existe em cache
    }
  }

  const res = await fetchImpl(IBGE_CNAE_SUBCLASSES_URL, {
    headers: { accept: "application/json", "user-agent": "WDTECH-Fiscal-Manager/1.0.0" },
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) {
    throw new Error(`IBGE CNAE retornou HTTP ${res.status}.`);
  }
  const raw = await res.json();
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error("Resposta vazia da API oficial IBGE CNAE.");
  }

  const seen = new Set();
  const items = [];
  for (const row of raw) {
    const codigo = normalizeCnae(row.id);
    if (codigo.length !== 7 || seen.has(codigo)) continue;
    seen.add(codigo);
    items.push({
      codigo,
      codigoFormatado: formatCnae(codigo),
      descricao: String(row.descricao || "").trim(),
      classe: row.classe?.descricao || null,
      grupo: row.classe?.grupo?.descricao || null,
      divisao: row.classe?.grupo?.divisao?.descricao || null,
      secao: row.classe?.grupo?.divisao?.secao?.descricao || null,
    });
  }

  const catalog = {
    source: "IBGE — Serviço de Dados CNAE 2.3 (Subclasses)",
    url: IBGE_CNAE_SUBCLASSES_URL,
    fetchedAt: new Date().toISOString(),
    count: items.length,
    items,
  };
  await atomicWriteJson(filePath, catalog);
  return catalog;
}

export async function searchCnaeCatalog(query, { dataDir = getDataDir(), fetchImpl = fetch, limit = 30 } = {}) {
  const catalog = await ensureIbgeCnaeCatalog({ dataDir, fetchImpl });
  const raw = String(query || "").trim();
  const digits = normalizeCnae(raw);
  const lower = raw.toLowerCase();

  let matches = catalog.items;
  if (raw) {
    matches = catalog.items.filter((item) => {
      if (digits && item.codigo.includes(digits)) return true;
      return (
        item.descricao.toLowerCase().includes(lower) ||
        (item.classe && item.classe.toLowerCase().includes(lower)) ||
        (item.divisao && item.divisao.toLowerCase().includes(lower))
      );
    });
  }

  return {
    source: catalog.source,
    fetchedAt: catalog.fetchedAt,
    totalCatalog: catalog.count,
    totalMatches: matches.length,
    items: matches.slice(0, Math.min(Math.max(Number(limit) || 30, 1), 100)),
  };
}
