// Contexto de apuração da Reforma Tributária; não confundir CRT com regime de IRPJ.
export const REGIME_IDS = ["mei","simples_nacional","simples_nacional_regular_ibscbs","lucro_presumido","lucro_real"];
export function resolveFiscalRegime(base, confirmation, referenceDate) {
  const crt = String(base?.crtAnsg || "").trim();
  const cnpj = String(base?.cnpj || "");
  const date = String(referenceDate || "");
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const confirmed = valid && confirmation && confirmation.cnpj === cnpj &&
    confirmation.crt === crt && confirmation.validFrom <= date && date <= confirmation.validTo;
  if (confirmed && REGIME_IDS.includes(confirmation.regime)) return { regime: confirmation.regime, source: "confirmação contábil", confirmed: true, crt, cnpj };
  if (crt === "4") return { regime: "mei", source: "CRT 4", confirmed: true, crt, cnpj };
  if (valid && date < "2027-01-01" && ["1","2"].includes(crt)) return { regime: "simples_nacional", source: "CRT ANSG (2026)", confirmed: true, crt, cnpj };
  return { regime: null, source: crt === "3" ? "CRT 3 não distingue Lucro Real/Presumido" : "Confirmar regime e opção de IBS/CBS para a vigência", confirmed: false, crt, cnpj };
}
export function validateFiscalConfirmation(base, input) {
  const crt = String(base?.crtAnsg || "");
  const cnpj = String(base?.cnpj || "");
  const regime = input?.regime;
  if (!/^\d{14}$/.test(cnpj) || !REGIME_IDS.includes(regime)) throw new Error("CNPJ ou regime inválido.");
  const allowed = crt === "4" ? ["mei"] : ["1","2"].includes(crt) ? ["simples_nacional","simples_nacional_regular_ibscbs"] : crt === "3" ? ["lucro_real","lucro_presumido"] : [];
  if (!allowed.includes(regime)) throw new Error("Regime incompatível com o CRT da empresa no ANSG.");
  const validDate = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v;
  const { validFrom, validTo } = input;
  if (!validDate(validFrom) || !validDate(validTo) || validFrom > validTo) throw new Error("Informe o período de vigência confirmado pela contabilidade.");
  if (regime === "simples_nacional_regular_ibscbs" && validFrom < "2027-01-01") throw new Error("O Simples Híbrido produz efeitos a partir de 2027.");
  return { cnpj, crt, regime, validFrom, validTo };
}
export function selectiveTaxReview(referenceDate) {
  if (String(referenceDate) < "2027-01-01") return { aplicavel: false, fundamento: "EC 132/2023: IS a partir de 2027", status: "fora_da_vigencia" };
  return { aplicavel: null, fundamento: "LC 214/2025, arts. 409 e 424 e Anexo XVII; MP 1.399/2026", status: "revisar_ncm_operacao_e_sujeito_passivo" };
}
