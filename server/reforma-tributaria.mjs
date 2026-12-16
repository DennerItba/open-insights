import { selectiveTaxReview } from "./fiscal-regime.mjs";
import { normalizeNcm } from "../src/services/fiscal-local-core.js";
import { matchCestForNcm, normalizeCest } from "./cest.mjs";
import { validateCstAndClassTrib } from "./rtc-catalog.mjs";

export const LEGAL_BASE = [
  {
    id: "ec-132-2023",
    norma: "Emenda Constitucional nº 132/2023",
    publicacao: "2023-12-20",
    vigencia: "2023-12-20 a vigente",
    orgao: "Congresso Nacional / Planalto",
    url: "https://www.planalto.gov.br/ccivil_03/constituicao/emendas/emc/emc132.htm",
    resumo: "Altera o Sistema Tributário Nacional, institui IBS, CBS e Imposto Seletivo e define o cronograma constitucional de transição 2026–2033.",
  },
  {
    id: "lc-214-2025",
    norma: "Lei Complementar nº 214/2025",
    publicacao: "2025-01-16",
    vigencia: "2025-01-16 a vigente",
    orgao: "Presidência da República / Planalto",
    url: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm",
    resumo: "Institui IBS, CBS e Imposto Seletivo; define fato gerador, base de cálculo, não cumulatividade plena, regimes diferenciados, regimes específicos e Anexos I a XV.",
  },
  {
    id: "lc-227-2026",
    norma: "Lei Complementar nº 227/2026",
    publicacao: "2026-01-13",
    vigencia: "2026-01-13 a vigente",
    orgao: "Presidência da República / Planalto",
    url: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp227.htm",
    resumo: "Institui o Comitê Gestor do IBS (CGIBS), regulamenta o contencioso administrativo do IBS, normas gerais do ITCMD e ajustes na LC 214/2025 e LC 123/2006.",
  },
  {
    id: "lc-123-2006",
    norma: "Lei Complementar nº 123/2006 (Simples Nacional)",
    publicacao: "2006-12-14",
    vigencia: "2006-12-14 a vigente",
    orgao: "Presidência da República / Planalto",
    url: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp123.htm",
    resumo: "Estatuto Nacional da Microempresa e da Empresa de Pequeno Porte; disciplina o recolhimento unificado no DAS, MEI e a convivência/opção regular de IBS e CBS na transição.",
  },
  {
    id: "lc-87-1996",
    norma: "Lei Complementar nº 87/1996 (Lei Kandir — ICMS)",
    publicacao: "1996-09-13",
    vigencia: "1996-09-13 a 2032-12-31 (transição)",
    orgao: "Presidência da República / Planalto",
    url: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp87.htm",
    resumo: "Normas gerais do ICMS sobre circulação de mercadorias e serviços de transporte/comunicação, com redução escalonada entre 2029 e 2032 na transição para o IBS.",
  },
  {
    id: "lc-116-2003",
    norma: "Lei Complementar nº 116/2003 (ISSQN)",
    publicacao: "2003-07-31",
    vigencia: "2003-07-31 a 2032-12-31 (transição)",
    orgao: "Presidência da República / Planalto",
    url: "https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp116.htm",
    resumo: "Normas gerais do Imposto Sobre Serviços de Qualquer Natureza (ISSQN) e lista de serviços, com redução progressiva de 2029 a 2032 até a substituição integral pelo IBS.",
  },
  {
    id: "dec-12955-2026",
    norma: "Decreto nº 12.955/2026",
    publicacao: "2026-04-29",
    vigencia: "2026-04-29 a vigente",
    orgao: "Presidência da República / Planalto",
    url: "https://www.planalto.gov.br/",
    resumo: "Regulamenta a Contribuição sobre Bens e Serviços (CBS), detalhando fato gerador, base de cálculo, créditos não cumulativos, ressarcimento e integração técnica com o CGIBS.",
  },
  {
    id: "res-cgsn-196-2026",
    norma: "Resolução CGSN nº 196/2026",
    publicacao: "2026-11-16",
    vigencia: "2026-11-16 a vigente",
    orgao: "Comitê Gestor do Simples Nacional (RFB)",
    url: "https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/acoes-e-programas/reforma-tributaria-do-consumo/legislacao",
    resumo: "Adapta as Resoluções CGSN nº 140/2018 e nº 190/2026 à transição IBS/CBS 2027–2033, limites de transferência de crédito e prazos de opção pelo recolhimento regular de IBS/CBS.",
  },
  {
    id: "portal-nfe-it-2025-002",
    norma: "Informe Técnico 2025.002 & NT 2025.002-RTC v1.50 (NF-e / NFC-e)",
    publicacao: "2026-10-30",
    vigencia: "2026-01-01 a vigente",
    orgao: "Portal Nacional NF-e / ENCAT / RFB",
    url: "https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=%2FNJarYc9nus%3D",
    resumo: "Publica as tabelas de domínio oficiais de CST IBS/CBS, cClassTrib, referenciamento item a item na devolução (VC02-14), reformulação monofásica de combustíveis (v1.50) e compatibilidade por modelo de documento (NF-e / NFC-e).",
  },
  {
    id: "nt-2026-008-rtc",
    norma: "Nota Técnica 2026.008 (v1.01 e v1.02) — Cálculo por fora e Valor Líquido sem Tributos",
    publicacao: "2026-12-14",
    vigencia: "2026-12-14 a vigente (v1.02) · 2027-01-01 (v1.01 por fora)",
    orgao: "Portal Nacional NF-e / ENCAT / RFB",
    url: "https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=04BIflQt1aY=",
    resumo: "Regulamenta a soma por fora de CBS, IBS UF e IBS Município no total da venda (vNFTot — LC 214/2025, art. 12, v1.01) e as tags de valor líquido sem tributos por item e total (vUnComLiq, vProdLiq e vProdLiqTot — v1.02).",
  },
  {
    id: "cgibs-regulamentacao",
    norma: "Atos Conjuntos RFB / Comitê Gestor do IBS (CGIBS)",
    publicacao: "2026-01-13",
    vigencia: "2026 a vigente",
    orgao: "Comitê Gestor do IBS (CGIBS) / RFB",
    url: "https://www.cgibs.gov.br/",
    resumo: "Atos normativos conjuntos, manuais operacionais e regulamentação integrada de arrecadação, fiscalização e obrigações acessórias do IBS e da CBS.",
  },
];

export const TRANSITION_SCHEDULE = [
  {
    periodo: "2026",
    startYear: 2026,
    endYear: 2026,
    fase: "Fase inicial / Ano-teste (LC 214/2025, art. 343)",
    tipoAliquota: "aliquota_teste",
    cbsTestePercentual: 0.9,
    ibsEstadualTestePercentual: 0.1,
    ibsMunicipalTestePercentual: 0.0,
    icmsIssReducaoPercentual: 0,
    pisCofinsExtinto: false,
    impostoSeletivoAtivo: false,
    regras:
      "Alíquotas de teste (CBS 0,9% e IBS estadual 0,1%), compensáveis com PIS/COFINS ou dispensadas mediante cumprimento das obrigações acessórias conforme LC 214/2025 e Decreto 12.955/2026. Simples Nacional dispensado do recolhimento teste em 2026.",
  },
  {
    periodo: "2027",
    startYear: 2027,
    endYear: 2027,
    fase: "Início efetivo da CBS e Imposto Seletivo; IBS estadual/municipal em teste",
    tipoAliquota: "referencia_oficial_pendente",
    cbsTestePercentual: null,
    ibsEstadualTestePercentual: 0.05,
    ibsMunicipalTestePercentual: 0.05,
    icmsIssReducaoPercentual: 0,
    pisCofinsExtinto: true,
    impostoSeletivoAtivo: true,
    regras:
      "Extinção de PIS/COFINS e redução a zero do IPI (exceto ZFM). CBS entra em vigor com alíquota de referência definida por ato oficial do Senado/RFB (não fixada artificialmente no sistema). IBS mantém alíquota teste de 0,1% (0,05% UF + 0,05% Município). Início do Imposto Seletivo.",
  },
  {
    periodo: "2028",
    startYear: 2028,
    endYear: 2028,
    fase: "Continuidade da CBS plena e IBS em teste",
    tipoAliquota: "referencia_oficial_pendente",
    cbsTestePercentual: null,
    ibsEstadualTestePercentual: 0.05,
    ibsMunicipalTestePercentual: 0.05,
    icmsIssReducaoPercentual: 0,
    pisCofinsExtinto: true,
    impostoSeletivoAtivo: true,
    regras: "Mantém CBS vigente, Imposto Seletivo e IBS de 0,1% (0,05% estadual + 0,05% municipal) enquanto ICMS e ISS permanecem integrais.",
  },
  {
    periodo: "2029 a 2032",
    startYear: 2029,
    endYear: 2032,
    fase: "Transição progressiva ICMS/ISS → IBS (10% ao ano)",
    tipoAliquota: "referencia_oficial_pendente",
    cbsTestePercentual: null,
    ibsEstadualTestePercentual: null,
    ibsMunicipalTestePercentual: null,
    icmsIssReducaoPercentual: 10,
    pisCofinsExtinto: true,
    impostoSeletivoAtivo: true,
    regras:
      "Redução escalonada de ICMS e ISS (10% em 2029, 20% em 2030, 30% em 2031, 40% em 2032) com elevação proporcional das alíquotas de IBS estadual e municipal fixadas por cada ente federativo.",
  },
  {
    periodo: "2033",
    startYear: 2033,
    endYear: 9999,
    fase: "Vigência integral do IBS e da CBS",
    tipoAliquota: "referencia_oficial_pendente",
    cbsTestePercentual: null,
    ibsEstadualTestePercentual: null,
    ibsMunicipalTestePercentual: null,
    icmsIssReducaoPercentual: 100,
    pisCofinsExtinto: true,
    impostoSeletivoAtivo: true,
    regras: "Extinção integral de ICMS e ISS. Vigência plena do IBS (estadual + municipal), da CBS e do Imposto Seletivo.",
  },
];

export const TAX_TREATMENTS = [
  { id: "tributacao_integral", nome: "Tributação integral", cstTipico: "000", fundamento: "LC 214/2025, arts. 4º a 15", condicoes: "Operações onerosas com bens ou serviços não enquadradas em exceção legal.", excecoes: "Anexos I a XV e regimes específicos." },
  { id: "aliquota_zero", nome: "Alíquota zero", cstTipico: "200", fundamento: "LC 214/2025, arts. 125, 146, 147 e Anexos I, XIV, XV", condicoes: "Cesta Básica Nacional, hortícolas/frutas/ovos, medicamentos selecionados e itens expressamente listados.", excecoes: "Exige enquadramento cumulativo de NCM e descrição legal." },
  { id: "reducao_aliquota", nome: "Redução de alíquota (30% / 60%)", cstTipico: "200", fundamento: "LC 214/2025, arts. 126 a 145 e Anexos II a XIII", condicoes: "Alimentos destinados ao consumo humano, higiene pessoal/limpeza, insumos agropecuários, saúde e educação.", excecoes: "Não se aplica por segmento genérico; conferir anexo e NCM." },
  { id: "imunidade", nome: "Imunidade", cstTipico: "410", fundamento: "CF/88, art. 150, VI; LC 214/2025, art. 9º", condicoes: "Livros, jornais, periódicos, papel destinado à impressão, exportações e hipóteses constitucionais.", excecoes: "Limitada estritamente às hipóteses constitucionais." },
  { id: "isencao", nome: "Isenção", cstTipico: "400", fundamento: "LC 214/2025 (hipóteses expressas)", condicoes: "Quando prevista expressamente em lei complementar.", excecoes: "Exige comprovação documental e vigência." },
  { id: "nao_incidencia", nome: "Não incidência", cstTipico: "410", fundamento: "LC 214/2025, art. 6º", condicoes: "Transferências entre estabelecimentos do mesmo contribuinte e demais hipóteses do art. 6º.", excecoes: "Verificar operações equiparadas onerosas." },
  { id: "suspensao", nome: "Suspensão", cstTipico: "550", fundamento: "LC 214/2025, arts. 82 a 90", condicoes: "Regimes aduaneiros especiais, exportação indireta e hipóteses expressas.", excecoes: "Descumprimento de condição converte em tributação integral." },
  { id: "diferimento", nome: "Diferimento", cstTipico: "510", fundamento: "LC 214/2025 (insumos agropecuários e energia)", condicoes: "Operações específicas com insumos agropecuários/aquícolas e hipóteses previstas em lei.", excecoes: "Encerramento do diferimento na etapa subsequente." },
  { id: "monofasica", nome: "Tributação monofásica", cstTipico: "620", fundamento: "LC 214/2025, arts. 172 a 180", condicoes: "Combustíveis e lubrificantes com alíquotas ad rem uniformes em todo o território nacional.", excecoes: "Restrita aos produtos definidos na seção de combustíveis." },
  { id: "credito_presumido", nome: "Créditos presumidos", cstTipico: "800", fundamento: "LC 214/2025, arts. 164 a 171", condicoes: "Aquisições de produtor rural não contribuinte, resíduos sólidos recicláveis e bens usados.", excecoes: "Sujeito a requisitos formais e escrituração." },
  { id: "regime_diferenciado", nome: "Regimes diferenciados", cstTipico: "200", fundamento: "LC 214/2025, Título IV (arts. 125 a 171)", condicoes: "Reduções de alíquota, alíquota zero e crédito presumido em hipóteses legais.", excecoes: "Aplicação condicionada a requisitos técnicos do item." },
  { id: "regime_especifico", nome: "Regimes específicos", cstTipico: "810", fundamento: "LC 214/2025, Título V (arts. 172 a 312)", condicoes: "Combustíveis, serviços financeiros, planos de saúde, bares/restaurantes, hotelaria, bens imóveis.", excecoes: "Regras próprias de base de cálculo e aproveitamento de créditos." },
  { id: "transferencia", nome: "Transferências", cstTipico: "410", fundamento: "LC 214/2025, art. 6º, II", condicoes: "Remessa de bens entre estabelecimentos do mesmo titular.", excecoes: "Conferir obrigações acessórias e CFOP." },
  { id: "exportacao", nome: "Exportações", cstTipico: "410", fundamento: "CF/88; LC 214/2025, arts. 79 a 81", condicoes: "Exportação direta ou indireta de bens e serviços com manutenção integral de créditos.", excecoes: "Exige comprovação efetiva da saída ao exterior." },
  { id: "importacao", nome: "Importações", cstTipico: "000", fundamento: "LC 214/2025, arts. 63 a 78", condicoes: "Incidência de IBS e CBS na importação de bens materiais, imateriais e serviços.", excecoes: "Regimes aduaneiros especiais e imunidades." },
  { id: "imposto_seletivo", nome: "Imposto Seletivo (IS)", cstTipico: "IS", fundamento: "EC 132/2023; LC 214/2025, arts. 409 a 440", condicoes: "Bens prejudiciais à saúde ou ao meio ambiente (veículos, embarcações, cigarros, bebidas alcoólicas e açucaradas, minerais extraídos).", excecoes: "Vigência a partir de 2027; alíquotas de 2027 disciplinadas pela MP 1.399/2026, sujeita a alterações e conversão." },
];

export const COMMERCIAL_SEGMENTS = [
  { id: "supermercados", nome: "Supermercados", anexos: ["Anexo I (Cesta Básica)", "Anexo VII (Alimentos)", "Anexo VIII (Higiene/Limpeza)", "Anexo XV (Hortícolas/Ovos)"], alerta: "Mix heterogêneo: nunca atribuir benefício a todos os itens; avaliar produto a produto." },
  { id: "mercearias", nome: "Mercearias", anexos: ["Anexo I", "Anexo VII", "Anexo XV"], alerta: "Diferenciar alimentos essenciais de bebidas açucaradas/alcoólicas (sujeitas ao IS em 2027)." },
  { id: "atacadistas", nome: "Atacadistas", anexos: ["Anexo I", "Anexo VII", "Anexo VIII"], alerta: "Considerar regime do destinatário, operação interestadual e créditos não cumulativos." },
  { id: "distribuidoras", nome: "Distribuidoras", anexos: ["Conforme linha de mercadorias"], alerta: "Avaliar monofasia (combustíveis) e substituição tributária residual até 2032." },
  { id: "acougues", nome: "Açougues", anexos: ["Anexo I (Carnes Cesta Básica)"], alerta: "Conferir NCM e cortes contemplados no Anexo I da LC 214/2025." },
  { id: "hortifrutis", nome: "Hortifrutis", anexos: ["Anexo XV (Hortícolas, Frutas e Ovos)"], alerta: "Produtos in natura/min. processados conforme Anexo XV; industrializados seguem regra geral." },
  { id: "padarias", nome: "Padarias", anexos: ["Anexo I", "Regime específico bares/restaurantes (quando aplicável)"], alerta: "Separar revenda de mercadorias de fornecimento de alimentação preparada." },
  { id: "restaurantes", nome: "Restaurantes", anexos: ["Regime específico (LC 214/2025, arts. 273 a 277)"], alerta: "Regime específico de bares e restaurantes possui redução e vedação de créditos próprios." },
  { id: "farmacias", nome: "Farmácias", anexos: ["Anexo XIV (Medicamentos alíquota zero)", "Anexo XIII (Dispositivos médicos)", "Anexo VIII (Higiene)"], alerta: "Cosméticos e conveniência não recebem benefício de medicamentos." },
  { id: "materiais_construcao", nome: "Materiais de construção", anexos: ["Regra geral / CEST Seg. 10"], alerta: "Predominância de tributação integral; atenção ao ICMS-ST durante transição 2026–2032." },
  { id: "autopecas", nome: "Autopeças", anexos: ["Regra geral / CEST Seg. 01"], alerta: "Atenção à convivência com ICMS-ST na transição e créditos na cadeia B2B." },
  { id: "pet_shops", nome: "Pet shops", anexos: ["Regra geral / CEST Seg. 22"], alerta: "Rações e acessórios em regra geral; verificar medicamentos veterinários específicos." },
  { id: "vestuario", nome: "Vestuário", anexos: ["Regra geral"], alerta: "Sem redução geral na LC 214/2025; avaliar regime da empresa (Simples vs. Normal)." },
  { id: "eletronicos", nome: "Eletrônicos", anexos: ["Regra geral / CEST Seg. 21"], alerta: "Atenção à Zona Franca de Manaus (IPI preservado para concorrentes)." },
  { id: "bebidas", nome: "Bebidas", anexos: ["Imposto Seletivo (2027) — alcoólicas e açucaradas"], alerta: "Bebidas alcoólicas e açucaradas têm incidência adicional do Imposto Seletivo a partir de 2027." },
  { id: "agropecuarios", nome: "Produtos agropecuários", anexos: ["Anexo IX (Insumos Agropecuários)", "Diferimento / Crédito Presumido"], alerta: "Exige verificação da destinação agropecuária e condição do adquirente." },
  { id: "outros", nome: "Demais segmentos comerciais", anexos: ["Conforme LC 214/2025"], alerta: "Classificação individual obrigatória por NCM, descrição, operação e regime." },
];

export const COMPANY_REGIMES = {
  mei: {
    id: "mei",
    nome: "MEI (Microempreendedor Individual)",
    recolheIbsCbsForaDas: false,
    observacao: "Permanece no SIMEI; não destaca IBS/CBS no regime regular e não transfere crédito integral.",
  },
  simples_nacional: {
    id: "simples_nacional",
    nome: "Simples Nacional (Recolhimento pelo DAS)",
    recolheIbsCbsForaDas: false,
    observacao: "Conforme LC 214/2025, LC 227/2026 e Resolução CGSN 196/2026: dispensado da alíquota teste em 2026; a partir de 2027 recolhe pelo DAS e transfere crédito limitado ao montante efetivamente pago no DAS.",
  },
  simples_nacional_regular_ibscbs: {
    id: "simples_nacional_regular_ibscbs",
    nome: "Simples Nacional — Opção pelo Recolhimento Regular de IBS/CBS",
    recolheIbsCbsForaDas: true,
    observacao: "Opção prevista na LC 214/2025 e regulamentada pela Resolução CGSN 196/2026: recolhe IBS e CBS fora do DAS, permitindo aproveitamento e transferência integral de créditos na cadeia B2B.",
  },
  lucro_presumido: {
    id: "lucro_presumido",
    nome: "Regime Normal — Lucro Presumido",
    recolheIbsCbsForaDas: true,
    observacao: "Sujeito integralmente ao IBS e à CBS (não cumulatividade plena) conforme cronograma 2026–2033.",
  },
  lucro_real: {
    id: "lucro_real",
    nome: "Regime Normal — Lucro Real",
    recolheIbsCbsForaDas: true,
    observacao: "Sujeito integralmente ao IBS e à CBS (não cumulatividade plena) conforme cronograma 2026–2033.",
  },
};

export function getTransitionStage(referenceDate = new Date().toISOString().slice(0, 10)) {
  const year = Number(String(referenceDate).slice(0, 4)) || 2026;
  return TRANSITION_SCHEDULE.find((s) => year >= s.startYear && year <= s.endYear) ?? TRANSITION_SCHEDULE[0];
}

export const AUDIT_STATUSES = {
  sem_divergencias_campos_avaliados: "Sem divergências nos campos efetivamente avaliados",
  divergencia_identificada: "Divergência identificada",
  cadastro_incompleto: "Cadastro incompleto",
  regra_nao_parametrizada: "Regra legal não parametrizada",
  fonte_indisponivel: "Fonte indisponível",
  conflito_referencias: "Conflito entre referências",
  revisao_especializada: "Revisão especializada necessária",
};

export function evaluateReformaAudit({
  product,
  rtcCatalog = null,
  ncmCatalog = null,
  cestLocalCatalog = null,
  companyRegime = "lucro_real",
  documentType = "NFE",
  referenceDate = new Date().toISOString().slice(0, 10),
  conflictingRules = false,
}) {
  const ncmRaw = String(product.ncm || "").trim();
  const ncmNorm = normalizeNcm(ncmRaw);
  const cestRaw = String(product.cest || "").trim();
  const cestNorm = normalizeCest(cestRaw);
  const cstIbsCbs = String(product.cstIbsCbs || "").trim();
  const cClassTrib = String(product.cClassTrib || "").trim();

  const stage = getTransitionStage(referenceDate);
  const regimeInfo = COMPANY_REGIMES[companyRegime] ?? { id: "nao_confirmado", nome: "Regime não confirmado", recolheIbsCbsForaDas: null, observacao: "Confirme a classificação e a vigência da empresa." };

  const issues = [];
  let hasDivergence = false;
  let hasIncomplete = false;
  let hasSourceUnavailable = false;
  let hasUnparameterized = false;

  if (regimeInfo.id === "nao_confirmado") {
    hasIncomplete = true;
    issues.push({ campo: "Regime tributário", severidade: "alta", mensagem: regimeInfo.observacao });
  }
  const impostoSeletivo = selectiveTaxReview(referenceDate, ncmRaw);
  if (impostoSeletivo.status === "candidato_anexo_xvii") issues.push({ campo: "IS", severidade: "alta", mensagem: "NCM candidato ao IS: verificar exceções, operação e sujeito passivo antes de aplicar alíquota." });

  if (conflictingRules) {
    issues.push({ campo: "Regra Tributária", severidade: "alta", mensagem: "Conflito detectado entre referências/regras normativas aplicáveis; bloqueado para revisão especializada." });
  }

  // NCM
  if (!ncmRaw) {
    hasIncomplete = true;
    issues.push({ campo: "NCM", severidade: "alta", mensagem: "NCM ausente no cadastro do produto." });
  } else if (!ncmNorm) {
    hasDivergence = true;
    issues.push({ campo: "NCM", severidade: "alta", mensagem: `NCM "${ncmRaw}" com formato inválido.` });
  } else if (!ncmCatalog) {
    hasSourceUnavailable = true;
    issues.push({ campo: "NCM", severidade: "media", mensagem: "Tabela NCM oficial indisponível localmente." });
  } else if (!ncmCatalog.entries.some((e) => e.code === ncmNorm)) {
    hasDivergence = true;
    issues.push({ campo: "NCM", severidade: "alta", mensagem: `NCM ${ncmNorm} não localizado na tabela oficial vigente.` });
  }

  // CEST
  if (cestRaw && !cestNorm) {
    hasDivergence = true;
    issues.push({ campo: "CEST", severidade: "media", mensagem: `CEST "${cestRaw}" fora do formato de 7 dígitos.` });
  } else if (cestLocalCatalog && ncmNorm) {
    const match = matchCestForNcm(ncmNorm, cestLocalCatalog, []);
    if (match.multipleMatches) {
      issues.push({ campo: "CEST", severidade: "media", mensagem: "Múltiplos CESTs possíveis para o NCM; revisão especializada necessária." });
    } else if (!cestNorm && match.candidates.length === 1) {
      hasIncomplete = true;
      issues.push({ campo: "CEST", severidade: "media", mensagem: `Possível CEST (${match.candidates[0].formatted}) ausente no cadastro.` });
    }
  }

  // CST IBS/CBS + cClassTrib
  const rtcCheck = validateCstAndClassTrib(rtcCatalog, cstIbsCbs, cClassTrib, referenceDate, documentType);
  if (rtcCheck.status === "ausente") {
    if (regimeInfo.recolheIbsCbsForaDas === true) {
      hasIncomplete = true;
      issues.push({ campo: "IBS/CBS", severidade: "alta", mensagem: `CST IBS/CBS e cClassTrib ausentes para empresa no regime "${regimeInfo.nome}".` });
    } else {
      issues.push({ campo: "IBS/CBS", severidade: "baixa", mensagem: `Empresa no regime "${regimeInfo.nome}": verificar obrigatoriedade de preenchimento conforme ${stage.periodo} e Res. CGSN 196/2026.` });
    }
  } else if (rtcCheck.status === "fonte_indisponivel") {
    hasSourceUnavailable = true;
    for (const msg of rtcCheck.issues) issues.push({ campo: "IBS/CBS", severidade: "media", mensagem: msg });
  } else if (rtcCheck.status === "divergente") {
    hasDivergence = true;
    for (const msg of rtcCheck.issues) issues.push({ campo: "IBS/CBS", severidade: "alta", mensagem: msg });
  }

  if (stage.tipoAliquota === "referencia_oficial_pendente") {
    hasUnparameterized = true;
  }

  let classificacao;
  if (conflictingRules) classificacao = "conflito_referencias";
  else if (hasSourceUnavailable) classificacao = "fonte_indisponivel";
  else if (hasDivergence) classificacao = "divergencia_identificada";
  else if (hasIncomplete) classificacao = "cadastro_incompleto";
  else if (hasUnparameterized && !rtcCheck.valid) classificacao = "regra_nao_parametrizada";
  else if (issues.length > 0) classificacao = "revisao_especializada";
  else classificacao = "sem_divergencias_campos_avaliados";

  return {
    productId: String(product.id || ""),
    referenceDate,
    stage,
    regime: regimeInfo,
    impostoSeletivo,
    rtcValidation: rtcCheck,
    classificacao,
    classificacaoLabel: AUDIT_STATUSES[classificacao],
    issues,
    autorizaEscritaAnsg: false,
    avisoParcial:
      "A ausência de divergências nos campos avaliados não declara conformidade fiscal integral; descrição técnica, UF, operação e exceções legais exigem validação especializada.",
  };
}
