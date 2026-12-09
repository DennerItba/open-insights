import { NCM_OFFICIAL_URL, RTC_OFFICIAL_URL } from "../src/services/fiscal-reference.ts";

export const OFFICIAL_SOURCES = [
  {
    id: "siscomex_classif_ncm",
    name: "Portal Único Siscomex / Classif (NCM)",
    authority: "Receita Federal do Brasil / MDIC",
    url: NCM_OFFICIAL_URL,
    format: "JSON oficial (download público)",
    access: "gratuito_publico",
    integrated: true,
    checkable: true,
    notes: "Download direto automatizado com verificação SHA-256, hierarquia completa (capítulo, posição, subposição e item) e controle de vigência.",
  },
  {
    id: "receita_federal_nesh",
    name: "Receita Federal — Classificação Fiscal, NESH e Soluções de Consulta",
    authority: "Receita Federal do Brasil",
    url: "https://www.gov.br/receitafederal/pt-br/assuntos/aduana-e-comercio-exterior/classificacao-fiscal-de-mercadorias",
    format: "HTML / PDF (NESH e Soluções COSIT/Diana)",
    access: "gratuito_documental",
    integrated: true,
    checkable: true,
    notes: "A RFB publica NESH e Soluções de Consulta em formato documental (PDF/HTML), sem API JSON pública estruturada. Link oficial verificado para consulta direta.",
  },
  {
    id: "confaz_cest",
    name: "CONFAZ — Convênio ICMS 142/2018 (CEST)",
    authority: "Conselho Nacional de Política Fazendária",
    url: "https://www.confaz.fazenda.gov.br/legislacao/convenios/2018/CV142_18",
    format: "HTML / Anexos II a XXVI (Segmentos 01 a 28)",
    access: "gratuito_documental",
    integrated: true,
    checkable: true,
    notes: "CONFAZ publica o Convênio ICMS 142/2018 em anexos HTML sem API REST oficial. O MIT cruza segmentos oficiais, tabela tb_cest do ANSG e importação local versionada.",
  },
  {
    id: "portal_nfe_rtc",
    name: "Portal Nacional NF-e — Tabelas IBS/CBS e cClassTrib",
    authority: "ENCAT / Receita Federal / SEFAZ",
    url: RTC_OFFICIAL_URL,
    format: "Planilhas / Notas Técnicas (IT 2025.002)",
    access: "gratuito_documental",
    integrated: true,
    checkable: true,
    notes: "Leitura direta das tabelas tb_cst_ibs_cbs e tb_classtrib do ANSG e conferência estrutural conforme Informes Técnicos oficiais.",
  },
  {
    id: "sefaz_estaduais",
    name: "SEFAZ Estaduais (ST, Benefícios e Alíquotas Internas)",
    authority: "Secretarias de Fazenda Estaduais (27 UFs)",
    url: "https://www.confaz.fazenda.gov.br/",
    format: "Legislação estadual heterogênea (sem API nacional unificada)",
    access: "sem_api_unificada",
    integrated: false,
    checkable: false,
    notes: "Não existe API pública nacional unificada para regras estaduais de ICMS-ST. Requer parametrização por UF e operação.",
  },
  {
    id: "dou_imprensa_nacional",
    name: "Diário Oficial da União (DOU)",
    authority: "Imprensa Nacional",
    url: "https://www.in.gov.br/servicos/diario-oficial-da-uniao",
    format: "HTML / XML aberto",
    access: "gratuito_publico",
    integrated: true,
    checkable: true,
    notes: "Monitoramento de disponibilidade para consulta de atos normativos (Resoluções GECEX, Decretos, Leis e Instruções Normativas).",
  },
  {
    id: "planalto_legislacao",
    name: "Portal da Legislação do Planalto (LC 214/2025)",
    authority: "Presidência da República",
    url: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
    format: "HTML oficial",
    access: "gratuito_publico",
    integrated: true,
    checkable: true,
    notes: "Texto consolidado oficial da Lei Complementar nº 214/2025 (IBS, CBS e Imposto Seletivo) e legislação federal correlata.",
  },
  {
    id: "cg_ibs",
    name: "Comitê Gestor do IBS (CG-IBS)",
    authority: "Comitê Gestor do Imposto sobre Bens e Serviços",
    url: "https://www.gov.br/fazenda/pt-br/acesso-a-informacao/acoes-e-programas/reforma-tributaria",
    format: "Regulamentação em implantação (sem API pública estável)",
    access: "em_implantacao",
    integrated: false,
    checkable: true,
    notes: "Portal oficial da Reforma Tributária no Ministério da Fazenda. Endpoints públicos do CG-IBS serão integrados assim que publicados oficialmente.",
  },
  {
    id: "gs1_ccg_gtin",
    name: "GS1 Brasil / Cadastro Centralizado de GTIN (CCG - SVRS)",
    authority: "GS1 Brasil / SEFAZ Virtual RS",
    url: "https://dfe-portal.svrs.rs.gov.br/Ccg",
    format: "WebService SOAP (mTLS Certificado Digital ICP-Brasil) / API GS1 licenciada",
    access: "requer_credenciamento",
    integrated: false,
    checkable: false,
    notes: "A consulta online ao CCG exige Certificado Digital ICP-Brasil (e-CNPJ) e a API GS1 exige contrato/licença. Alternativa legítima ativa: validação estrutural GS1 local + cadastro ANSG + base auxiliar local.",
  },
];

const CACHE_TTL_MS = 15 * 60 * 1000;
let cachedChecks = null;
let cachedAt = 0;

async function probeUrl(url, fetchImpl = fetch) {
  const started = Date.now();
  try {
    const res = await fetchImpl(url, {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(6000),
      headers: { "user-agent": "WDTECH-Fiscal-Manager/1.1" },
    });
    const ok = res.status >= 200 && res.status < 400;
    return {
      status: ok ? "disponivel" : "indisponivel",
      httpStatus: res.status,
      latencyMs: Date.now() - started,
      checkedAt: new Date().toISOString(),
    };
  } catch (error) {
    return {
      status: "indisponivel",
      httpStatus: null,
      latencyMs: Date.now() - started,
      checkedAt: new Date().toISOString(),
      error: error instanceof Error ? error.message : "Falha de rede",
    };
  }
}

export async function getOfficialSourcesStatus({ force = false, fetchImpl = fetch } = {}) {
  const now = Date.now();
  if (!force && cachedChecks && now - cachedAt < CACHE_TTL_MS) {
    return { checkedAt: new Date(cachedAt).toISOString(), cached: true, sources: cachedChecks };
  }

  const results = await Promise.all(
    OFFICIAL_SOURCES.map(async (src) => {
      if (!src.checkable) {
        return {
          ...src,
          availability: src.access === "requer_credenciamento" ? "requer_credenciamento" : "sem_api_publica",
          httpStatus: null,
          latencyMs: null,
          checkedAt: new Date().toISOString(),
        };
      }
      const probe = await probeUrl(src.url, fetchImpl);
      return {
        ...src,
        availability: probe.status,
        httpStatus: probe.httpStatus,
        latencyMs: probe.latencyMs,
        checkedAt: probe.checkedAt,
        error: probe.error,
      };
    }),
  );

  cachedChecks = results;
  cachedAt = now;
  return { checkedAt: new Date(cachedAt).toISOString(), cached: false, sources: results };
}
