import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getNcmStatus, syncOfficialNcm } from "./ncm.mjs";
import { getRtcCatalogStatus, RFB_RTC_ONLINE_BASE } from "./rtc-catalog.mjs";
import { loadLocalCestCatalog } from "./cest.mjs";
import { getDataDir } from "./store.mjs";

export const IBGE_MUNICIPIOS_URL = "https://servicodados.ibge.gov.br/api/v1/localidades/municipios";

export const MONITORED_TABLES = [
  { id: "ncm", nome: "NCM (Nomenclatura Comum do Mercosul)", fonte: "Portal Único Siscomex / Classif (RFB)", url: "https://portalunico.siscomex.gov.br/classif/api/publico/nomenclatura/download/json", tipo: "conector_automatico", tributo: "NCM/IPI/IBS/CBS", frequenciaPadrao: "diaria" },
  { id: "municipios_ibge", nome: "Tabela de Municípios (IBGE — cMun)", fonte: "IBGE — API Oficial de Localidades", url: IBGE_MUNICIPIOS_URL, tipo: "conector_automatico", tributo: "IBS Municipal / ISS", frequenciaPadrao: "semanal" },
  { id: "cst_ibscbs", nome: "CST IBS/CBS", fonte: "Receita Federal do Brasil — Dados Abertos RTC", url: `${RFB_RTC_ONLINE_BASE}/situacoes-tributarias/cbs-ibs`, tipo: "conector_automatico", tributo: "IBS/CBS", frequenciaPadrao: "diaria" },
  { id: "cclasstrib", nome: "cClassTrib (Classificação Tributária)", fonte: "Receita Federal do Brasil — Dados Abertos RTC", url: `${RFB_RTC_ONLINE_BASE}/classificacoes-tributarias/cbs-ibs`, tipo: "conector_automatico", tributo: "IBS/CBS", frequenciaPadrao: "diaria" },
  { id: "cest", nome: "CEST (Convênio ICMS 142/2018)", fonte: "CONFAZ / ANSG", url: "https://www.confaz.fazenda.gov.br/legislacao/convenios/2018/CV142_18", tipo: "hibrido_ansg_importacao", tributo: "ICMS-ST", frequenciaPadrao: "semanal" },
  { id: "nesh", nome: "NESH (Notas Explicativas do Sistema Harmonizado)", fonte: "Receita Federal do Brasil", url: "https://www.gov.br/receitafederal/pt-br/assuntos/aduana-e-comercio-exterior/classificacao-fiscal-de-mercadorias", tipo: "importacao_assistida", tributo: "NCM", frequenciaPadrao: "mensal" },
  { id: "cfop", nome: "CFOP (Código Fiscal de Operações e Prestações)", fonte: "CONFAZ / Ajuste SINIEF", url: "https://www.confaz.fazenda.gov.br/", tipo: "importacao_assistida", tributo: "ICMS/IBS/CBS", frequenciaPadrao: "mensal" },
  { id: "cst_icms", nome: "CST ICMS", fonte: "CONFAZ / Convênio s/nº 1970", url: "https://www.confaz.fazenda.gov.br/", tipo: "importacao_assistida", tributo: "ICMS", frequenciaPadrao: "mensal" },
  { id: "csosn", nome: "CSOSN (Simples Nacional)", fonte: "CGSN / CONFAZ", url: "https://www.gov.br/receitafederal/", tipo: "importacao_assistida", tributo: "Simples Nacional", frequenciaPadrao: "mensal" },
  { id: "cst_pis", nome: "CST PIS", fonte: "Receita Federal do Brasil (EFD-Contribuições)", url: "https://www.gov.br/receitafederal/", tipo: "importacao_assistida", tributo: "PIS", frequenciaPadrao: "mensal" },
  { id: "cst_cofins", nome: "CST COFINS", fonte: "Receita Federal do Brasil (EFD-Contribuições)", url: "https://www.gov.br/receitafederal/", tipo: "importacao_assistida", tributo: "COFINS", frequenciaPadrao: "mensal" },
  { id: "cst_ipi", nome: "CST IPI", fonte: "Receita Federal do Brasil", url: "https://www.gov.br/receitafederal/", tipo: "importacao_assistida", tributo: "IPI", frequenciaPadrao: "mensal" },
  { id: "creditos_presumidos", nome: "Créditos Presumidos (IBS/CBS)", fonte: "Portal NF-e / LC 214/2025", url: "https://www.nfe.fazenda.gov.br/", tipo: "importacao_assistida", tributo: "IBS/CBS", frequenciaPadrao: "semanal" },
  { id: "cbenef", nome: "Benefícios Fiscais — cBenef (por UF)", fonte: "SEFAZ Estaduais (27 UFs)", url: "https://www.nfe.fazenda.gov.br/", tipo: "importacao_assistida", tributo: "ICMS", frequenciaPadrao: "semanal" },
  { id: "aliquotas_icms", nome: "Alíquotas Internas ICMS (27 UFs)", fonte: "SEFAZ Estaduais (27 UFs)", url: "https://www.confaz.fazenda.gov.br/", tipo: "importacao_assistida", tributo: "ICMS", frequenciaPadrao: "mensal" },
  { id: "aliquotas_interestaduais", nome: "Alíquotas Interestaduais ICMS", fonte: "Senado Federal / CONFAZ", url: "https://www.confaz.fazenda.gov.br/", tipo: "importacao_assistida", tributo: "ICMS", frequenciaPadrao: "mensal" },
  { id: "icms_st", nome: "ICMS-ST (Convênios e Protocolos)", fonte: "CONFAZ / SEFAZ Estaduais", url: "https://www.confaz.fazenda.gov.br/", tipo: "importacao_assistida", tributo: "ICMS-ST", frequenciaPadrao: "semanal" },
  { id: "mva", nome: "MVA (Margem de Valor Agregado)", fonte: "SEFAZ Estaduais (27 UFs)", url: "https://www.confaz.fazenda.gov.br/", tipo: "importacao_assistida", tributo: "ICMS-ST", frequenciaPadrao: "semanal" },
  { id: "fcp", nome: "FCP (Fundo de Combate à Pobreza)", fonte: "SEFAZ Estaduais (27 UFs)", url: "https://www.confaz.fazenda.gov.br/", tipo: "importacao_assistida", tributo: "ICMS/FCP", frequenciaPadrao: "mensal" },
  { id: "ibs_estadual", nome: "Alíquotas IBS Estadual", fonte: "Comitê Gestor do IBS (CGIBS)", url: "https://www.cgibs.gov.br/", tipo: "aguardando_ato_oficial", tributo: "IBS Estadual", frequenciaPadrao: "diaria" },
  { id: "ibs_municipal", nome: "Alíquotas IBS Municipal", fonte: "Comitê Gestor do IBS (CGIBS)", url: "https://www.cgibs.gov.br/", tipo: "aguardando_ato_oficial", tributo: "IBS Municipal", frequenciaPadrao: "diaria" },
  { id: "cbs", nome: "Alíquota de Referência CBS", fonte: "Receita Federal / Senado Federal", url: "https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/acoes-e-programas/reforma-tributaria-do-consumo/legislacao", tipo: "aguardando_ato_oficial", tributo: "CBS", frequenciaPadrao: "diaria" },
  { id: "imposto_seletivo", nome: "Imposto Seletivo (IS)", fonte: "Receita Federal / Planalto", url: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm", tipo: "aguardando_ato_oficial", tributo: "IS", frequenciaPadrao: "semanal" },
  { id: "reducoes_tributarias", nome: "Reduções Tributárias (Anexos LC 214/25)", fonte: "Planalto / Portal NF-e", url: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm", tipo: "importacao_assistida", tributo: "IBS/CBS", frequenciaPadrao: "semanal" },
  { id: "tratamentos_diferenciados", nome: "Tratamentos Diferenciados", fonte: "Planalto / RFB / CGIBS", url: "https://www.cgibs.gov.br/", tipo: "importacao_assistida", tributo: "IBS/CBS", frequenciaPadrao: "semanal" },
  { id: "notas_tecnicas_dfe", nome: "Notas Técnicas NF-e / NFC-e", fonte: "Portal Nacional NF-e / NFC-e", url: "https://www.nfe.fazenda.gov.br/", tipo: "monitoramento_http", tributo: "DF-e", frequenciaPadrao: "diaria" },
  { id: "informes_tecnicos", nome: "Informes Técnicos (IT Reforma Tributária)", fonte: "Portal Nacional NF-e", url: "https://www.nfe.fazenda.gov.br/", tipo: "monitoramento_http", tributo: "IBS/CBS", frequenciaPadrao: "diaria" },
  { id: "convenios_confaz", nome: "Convênios ICMS", fonte: "CONFAZ", url: "https://www.confaz.fazenda.gov.br/", tipo: "monitoramento_http", tributo: "ICMS", frequenciaPadrao: "semanal" },
  { id: "protocolos_confaz", nome: "Protocolos ICMS", fonte: "CONFAZ", url: "https://www.confaz.fazenda.gov.br/", tipo: "monitoramento_http", tributo: "ICMS-ST", frequenciaPadrao: "semanal" },
  { id: "ajustes_sinief", nome: "Ajustes SINIEF", fonte: "CONFAZ", url: "https://www.confaz.fazenda.gov.br/", tipo: "monitoramento_http", tributo: "DF-e/ICMS", frequenciaPadrao: "semanal" },
  { id: "leis_complementares", nome: "Leis Complementares (LC 214/25, LC 227/26)", fonte: "Portal da Legislação do Planalto", url: "https://www.planalto.gov.br/", tipo: "monitoramento_http", tributo: "Geral", frequenciaPadrao: "semanal" },
  { id: "decretos", nome: "Decretos Federais (Dec. 12.955/26)", fonte: "Portal da Legislação do Planalto / DOU", url: "https://www.in.gov.br/", tipo: "monitoramento_http", tributo: "CBS/Federal", frequenciaPadrao: "diaria" },
  { id: "resolucoes", nome: "Resoluções (CGSN 196/26, GECEX, CGIBS)", fonte: "CGSN / RFB / DOU", url: "https://www.in.gov.br/", tipo: "monitoramento_http", tributo: "Simples/NCM/IBS", frequenciaPadrao: "diaria" },
  { id: "instrucoes_normativas", nome: "Instruções Normativas RFB", fonte: "Receita Federal do Brasil / DOU", url: "https://www.gov.br/receitafederal/", tipo: "monitoramento_http", tributo: "Federal", frequenciaPadrao: "diaria" },
  { id: "atos_declaratorios", nome: "Atos Declaratórios / Conjuntos RFB-CGIBS", fonte: "RFB / CGIBS / DOU", url: "https://www.cgibs.gov.br/", tipo: "monitoramento_http", tributo: "IBS/CBS", frequenciaPadrao: "diaria" },
];

async function atomicWrite(filePath, content) {
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, content, { flag: "wx", mode: 0o600, encoding: "utf8" });
    await rename(tmp, filePath);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}

export async function syncIbgeMunicipios(dataDir = getDataDir(), fetchImpl = fetch) {
  const res = await fetchImpl(IBGE_MUNICIPIOS_URL, {
    signal: AbortSignal.timeout(30_000),
    headers: { accept: "application/json", "user-agent": "WDTECH-Fiscal-Manager/1.2" },
  });
  if (!res.ok) throw new Error(`API oficial do IBGE indisponível: HTTP ${res.status}`);
  const text = await res.text();
  const parsed = JSON.parse(text);
  if (!Array.isArray(parsed) || parsed.length < 5000) {
    throw new Error("Tabela de municípios IBGE incompleta ou formato inesperado.");
  }

  const entries = parsed.map((m) => ({
    codigoIbge: String(m.id),
    nome: String(m.nome || "").trim(),
    uf: String(m.microrregiao?.mesorregiao?.UF?.sigla || m["regiao-imediata"]?.["regiao-intermediaria"]?.UF?.sigla || "").trim(),
  }));

  const sha256 = createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
  const versionsDir = join(dataDir, "ibge");
  await mkdir(versionsDir, { recursive: true, mode: 0o700 });
  await atomicWrite(join(versionsDir, `${sha256}.json`), text);

  const snapshot = {
    schemaVersion: 1,
    id: "municipios_ibge",
    source: IBGE_MUNICIPIOS_URL,
    version: `IBGE-${new Date().toISOString().slice(0, 10)}`,
    publishedAt: new Date().toISOString().slice(0, 10),
    checkedAt: new Date().toISOString(),
    validFrom: "2026-01-01",
    validTo: "9999-12-31",
    act: "Tabela Oficial de Códigos de Municípios — IBGE",
    count: entries.length,
    sha256,
    importStatus: "concluida",
    reviewStatus: "referencia_oficial",
  };

  await atomicWrite(join(dataDir, "ibge-current.json"), JSON.stringify(snapshot, null, 2));
  return { snapshot, sample: entries.slice(0, 5) };
}

export async function getIbgeStatus(dataDir = getDataDir()) {
  try {
    const raw = await readFile(join(dataDir, "ibge-current.json"), "utf8");
    return { available: true, ...JSON.parse(raw) };
  } catch {
    return { available: false, count: 0, source: IBGE_MUNICIPIOS_URL };
  }
}

export async function getCentralTablesSummary(dataDir = getDataDir()) {
  const [ncm, ibge, rtc, cest] = await Promise.all([
    getNcmStatus(dataDir),
    getIbgeStatus(dataDir),
    getRtcCatalogStatus(dataDir),
    loadLocalCestCatalog(dataDir),
  ]);

  const rows = MONITORED_TABLES.map((t) => {
    if (t.id === "ncm") {
      return {
        ...t,
        versaoAtual: ncm.available ? ncm.published : "Não sincronizada",
        ultimaConsulta: ncm.checkedAt || null,
        ultimaAtualizacao: ncm.checkedAt || null,
        quantidadeRegistros: ncm.count || 0,
        sha256: ncm.sha256 || null,
        situacao: ncm.available ? "atualizada" : "pendente",
        operacional: true,
      };
    }
    if (t.id === "municipios_ibge") {
      return {
        ...t,
        versaoAtual: ibge.available ? ibge.version : "Não sincronizada",
        ultimaConsulta: ibge.checkedAt || null,
        ultimaAtualizacao: ibge.checkedAt || null,
        quantidadeRegistros: ibge.count || 0,
        sha256: ibge.sha256 || null,
        situacao: ibge.available ? "atualizada" : "pendente",
        operacional: true,
      };
    }
    if (t.id === "cst_ibscbs") {
      return {
        ...t,
        versaoAtual: rtc.available ? rtc.version : "Aguardando sincronização RFB",
        ultimaConsulta: rtc.checkedAt || null,
        ultimaAtualizacao: rtc.checkedAt || null,
        quantidadeRegistros: rtc.cstCount || 0,
        sha256: rtc.sha256 || null,
        situacao: rtc.available ? "atualizada" : "pendente",
        operacional: true,
      };
    }
    if (t.id === "cclasstrib") {
      return {
        ...t,
        versaoAtual: rtc.available ? rtc.version : "Aguardando sincronização RFB",
        ultimaConsulta: rtc.checkedAt || null,
        ultimaAtualizacao: rtc.checkedAt || null,
        quantidadeRegistros: rtc.cClassTribCount || 0,
        sha256: rtc.sha256 || null,
        situacao: rtc.available ? "atualizada" : "pendente",
        operacional: true,
      };
    }
    if (t.id === "cest") {
      return {
        ...t,
        versaoAtual: cest ? cest.act : "28 segmentos CONFAZ (+ ANSG)",
        ultimaConsulta: cest?.importedAt || null,
        ultimaAtualizacao: cest?.importedAt || null,
        quantidadeRegistros: cest?.count || 28,
        sha256: cest?.sha256 || null,
        situacao: cest ? "atualizada" : "importacao_assistida",
        operacional: true,
      };
    }
    return {
      ...t,
      versaoAtual: t.tipo === "aguardando_ato_oficial" ? "Aguardando ato oficial" : "Importação assistida",
      ultimaConsulta: null,
      ultimaAtualizacao: null,
      quantidadeRegistros: 0,
      sha256: null,
      situacao: t.tipo,
      operacional: false,
    };
  });

  const operacionais = rows.filter((r) => r.operacional).length;
  const atualizadas = rows.filter((r) => r.situacao === "atualizada").length;
  const pendentes = rows.filter((r) => r.situacao === "pendente").length;

  return {
    totalMonitoradas: rows.length,
    operacionais,
    atualizadas,
    pendentes,
    rows,
  };
}

export { syncOfficialNcm };
