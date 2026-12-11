import { COMPANY_REGIMES, getTransitionStage } from "./reforma-tributaria.mjs";

// Aritmética decimal exata via BigInt (escala fixa de 6 casas decimais; zero float em moeda)
const SCALE = 1_000_000n;
const HUNDRED_SCALED = 100n * SCALE;

export function parseDecimalScaled(value, fieldName) {
  if (value === null || value === undefined || value === "") return null;
  const normalized = String(value).trim().replace(",", ".");
  if (!/^-?\d+(?:\.\d{1,6})?$/.test(normalized)) {
    throw new Error(`Valor decimal inválido para ${fieldName}: "${value}".`);
  }
  const negative = normalized.startsWith("-");
  const unsigned = negative ? normalized.slice(1) : normalized;
  const [intPart, fracPart = ""] = unsigned.split(".");
  const paddedFrac = fracPart.padEnd(6, "0").slice(0, 6);
  const raw = BigInt(intPart) * SCALE + BigInt(paddedFrac);
  return negative ? -raw : raw;
}

export function mulScaled(a, b) {
  const prod = a * b;
  const half = SCALE / 2n;
  return prod >= 0n ? (prod + half) / SCALE : (prod - half) / SCALE;
}

export function divScaled(a, b) {
  if (b === 0n) throw new Error("Divisão por zero na aritmética fiscal.");
  const num = a * SCALE;
  const half = (b >= 0n ? b : -b) / 2n;
  const sameSign = (num >= 0n) === (b >= 0n);
  return sameSign ? (num + half) / b : (num - half) / b;
}

export function roundMoneyCents(scaled) {
  // Arredondamento HALF_UP para 2 casas decimais (centavos)
  const divisor = 10_000n; // 10^6 / 10^2
  const half = divisor / 2n;
  const cents = scaled >= 0n ? (scaled + half) / divisor : (scaled - half) / divisor;
  return cents * divisor;
}

export function formatScaled(scaled, decimals = 2) {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const factor = 10n ** BigInt(6 - decimals);
  const half = factor / 2n;
  const rounded = (abs + half) / factor;
  const intFactor = 10n ** BigInt(decimals);
  const intPart = rounded / intFactor;
  const fracPart = String(rounded % intFactor).padStart(decimals, "0");
  return `${negative ? "-" : ""}${intPart.toString()}.${fracPart}`;
}

export function simulateReformaTax(input) {
  const referenceDate =
    typeof input.referenceDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.referenceDate)
      ? input.referenceDate
      : new Date().toISOString().slice(0, 10);

  const stage = getTransitionStage(referenceDate);
  const regime = COMPANY_REGIMES[input.regime] ?? { id: "nao_confirmado", nome: "Regime não confirmado", recolheIbsCbsForaDas: false, observacao: "Selecione o regime da empresa." };
  const cstIbsCbs = String(input.cstIbsCbs || "").trim();
  const cClassTrib = String(input.cClassTrib || "").trim();
  const fundamentoLegal = String(input.fundamentoLegal || "").trim() || stage.fase;

  const pendencias = [];
  if (regime.id === "nao_confirmado") pendencias.push("Selecione o regime tributário; não é possível presumir Lucro Real.");

  const valorUnitario = parseDecimalScaled(input.valorUnitario, "valorUnitario");
  const quantidade = parseDecimalScaled(input.quantidade ?? "1", "quantidade");
  const desconto = parseDecimalScaled(input.desconto ?? "0", "desconto") ?? 0n;
  const acrescimos = parseDecimalScaled(input.acrescimos ?? "0", "acrescimos") ?? 0n;

  if (valorUnitario === null || valorUnitario < 0n) pendencias.push("Informe um valor unitário válido (>= 0).");
  if (quantidade === null || quantidade <= 0n) pendencias.push("Informe uma quantidade maior que zero.");
  if (desconto < 0n) pendencias.push("Desconto não pode ser negativo.");
  if (acrescimos < 0n) pendencias.push("Acréscimos não podem ser negativos.");

  if (!/^\d{3}$/.test(cstIbsCbs)) pendencias.push("Informe um CST IBS/CBS válido (3 dígitos).");
  if (!/^\d{6}$/.test(cClassTrib)) pendencias.push("Informe um cClassTrib válido (6 dígitos).");
  if (/^\d{3}$/.test(cstIbsCbs) && /^\d{6}$/.test(cClassTrib) && !cClassTrib.startsWith(cstIbsCbs)) {
    pendencias.push("CST IBS/CBS incompatível com o prefixo de cClassTrib.");
  }

  // Alíquotas: se o usuário não informou, só preenche automaticamente quando houver alíquota legalmente fixada (ex.: teste 2026)
  const aliqIbsUf =
    input.aliquotaIbsEstadual !== undefined && input.aliquotaIbsEstadual !== ""
      ? parseDecimalScaled(input.aliquotaIbsEstadual, "aliquotaIbsEstadual")
      : stage.ibsEstadualTestePercentual !== null
        ? parseDecimalScaled(String(stage.ibsEstadualTestePercentual), "aliquotaIbsEstadual")
        : null;

  const aliqIbsMun =
    input.aliquotaIbsMunicipal !== undefined && input.aliquotaIbsMunicipal !== ""
      ? parseDecimalScaled(input.aliquotaIbsMunicipal, "aliquotaIbsMunicipal")
      : stage.ibsMunicipalTestePercentual !== null
        ? parseDecimalScaled(String(stage.ibsMunicipalTestePercentual), "aliquotaIbsMunicipal")
        : null;

  const aliqCbs =
    input.aliquotaCbs !== undefined && input.aliquotaCbs !== ""
      ? parseDecimalScaled(input.aliquotaCbs, "aliquotaCbs")
      : stage.cbsTestePercentual !== null
        ? parseDecimalScaled(String(stage.cbsTestePercentual), "aliquotaCbs")
        : null;

  if (aliqIbsUf === null) pendencias.push(`Alíquota IBS Estadual não definida oficialmente para ${stage.periodo}; informe a alíquota de simulação para calcular.`);
  if (aliqIbsMun === null) pendencias.push(`Alíquota IBS Municipal não definida oficialmente para ${stage.periodo}; informe a alíquota de simulação para calcular.`);
  if (aliqCbs === null) pendencias.push(`Alíquota CBS não definida oficialmente para ${stage.periodo}; informe a alíquota de simulação para calcular.`);

  const redIbs = parseDecimalScaled(input.reducaoIbsPercentual ?? "0", "reducaoIbsPercentual") ?? 0n;
  const redCbs = parseDecimalScaled(input.reducaoCbsPercentual ?? "0", "reducaoCbsPercentual") ?? 0n;
  const diferimento = parseDecimalScaled(input.diferimentoPercentual ?? "0", "diferimentoPercentual") ?? 0n;
  const credPres = parseDecimalScaled(input.creditoPresumidoPercentual ?? "0", "creditoPresumidoPercentual") ?? 0n;

  for (const [label, val] of [
    ["Redução IBS", redIbs],
    ["Redução CBS", redCbs],
    ["Diferimento", diferimento],
    ["Crédito presumido", credPres],
  ]) {
    if (val < 0n || val > HUNDRED_SCALED) pendencias.push(`${label} deve estar entre 0% e 100%.`);
  }

  if (pendencias.length > 0) {
    return {
      bloqueado: true,
      pendencias,
      referenceDate,
      stage,
      regime,
      cstIbsCbs,
      cClassTrib,
      fundamentoLegal,
      resultado: null,
    };
  }

  const valorBruto = roundMoneyCents(mulScaled(valorUnitario, quantidade));
  const baseCalculo = roundMoneyCents(valorBruto - desconto + acrescimos);
  if (baseCalculo < 0n) {
    return {
      bloqueado: true,
      pendencias: ["Base de cálculo resultante é negativa (desconto superior ao valor bruto + acréscimos)."],
      referenceDate,
      stage,
      regime,
      cstIbsCbs,
      cClassTrib,
      fundamentoLegal,
      resultado: null,
    };
  }

  // Fatores de redução: aliquotaEfetiva = aliquota * (1 - reducao/100)
  const fatorIbs = divScaled(HUNDRED_SCALED - redIbs, HUNDRED_SCALED);
  const fatorCbs = divScaled(HUNDRED_SCALED - redCbs, HUNDRED_SCALED);

  const efetivaIbsUf = mulScaled(aliqIbsUf, fatorIbs);
  const efetivaIbsMun = mulScaled(aliqIbsMun, fatorIbs);
  const efetivaCbs = mulScaled(aliqCbs, fatorCbs);

  // Tratamento especial para Simples Nacional no DAS (não destaca IBS/CBS fora do DAS)
  const isSimplesDas = !regime.recolheIbsCbsForaDas;
  const calcTax = (base, ratePct) =>
    isSimplesDas ? 0n : roundMoneyCents(mulScaled(base, divScaled(ratePct, HUNDRED_SCALED)));

  const brutoIbsUf = calcTax(baseCalculo, efetivaIbsUf);
  const brutoIbsMun = calcTax(baseCalculo, efetivaIbsMun);
  const brutoCbs = calcTax(baseCalculo, efetivaCbs);

  const fatorDif = divScaled(diferimento, HUNDRED_SCALED);
  const diferidoIbsUf = roundMoneyCents(mulScaled(brutoIbsUf, fatorDif));
  const diferidoIbsMun = roundMoneyCents(mulScaled(brutoIbsMun, fatorDif));
  const diferidoCbs = roundMoneyCents(mulScaled(brutoCbs, fatorDif));

  const devidoIbsUf = brutoIbsUf - diferidoIbsUf;
  const devidoIbsMun = brutoIbsMun - diferidoIbsMun;
  const devidoCbs = brutoCbs - diferidoCbs;
  const totalDiferido = diferidoIbsUf + diferidoIbsMun + diferidoCbs;
  const totalTributosBruto = devidoIbsUf + devidoIbsMun + devidoCbs;

  const valorCreditoPresumido = isSimplesDas
    ? 0n
    : roundMoneyCents(mulScaled(baseCalculo, divScaled(credPres, HUNDRED_SCALED)));
  const totalTributosLiquido =
    totalTributosBruto > valorCreditoPresumido ? totalTributosBruto - valorCreditoPresumido : 0n;

  return {
    bloqueado: false,
    pendencias: [],
    referenceDate,
    stage,
    regime,
    cstIbsCbs,
    cClassTrib,
    fundamentoLegal,
    avisoSimulacao: isSimplesDas
      ? `Simulação para ${regime.nome}: recolhimento via DAS sem destaque regular de IBS/CBS (LC 214/2025 e Res. CGSN 196/2026).`
      : "Simulação realizada em aritmética decimal exata (BigInt). Não altera nenhum parâmetro do ERP ANSG.",
    resultado: {
      valorBruto: formatScaled(valorBruto, 2),
      desconto: formatScaled(desconto, 2),
      acrescimos: formatScaled(acrescimos, 2),
      baseCalculo: formatScaled(baseCalculo, 2),
      aliquotaEfetivaIbsEstadual: formatScaled(efetivaIbsUf, 4),
      aliquotaEfetivaIbsMunicipal: formatScaled(efetivaIbsMun, 4),
      aliquotaEfetivaCbs: formatScaled(efetivaCbs, 4),
      valorIbsEstadual: formatScaled(devidoIbsUf, 2),
      valorIbsMunicipal: formatScaled(devidoIbsMun, 2),
      valorCbs: formatScaled(devidoCbs, 2),
      valorDiferido: formatScaled(totalDiferido, 2),
      valorCreditoPresumido: formatScaled(valorCreditoPresumido, 2),
      totalTributosIbsCbs: formatScaled(totalTributosLiquido, 2),
      valorTotalComTributos: formatScaled(baseCalculo + totalTributosLiquido, 2),
    },
  };
}
