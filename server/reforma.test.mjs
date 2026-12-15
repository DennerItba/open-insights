import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { evaluateReformaAudit, getTransitionStage } from "./reforma-tributaria.mjs";
import { importRtcCatalog, listRtcVersions, loadLocalRtcCatalog, validateCstAndClassTrib } from "./rtc-catalog.mjs";
import { formatScaled, parseDecimalScaled, simulateReformaTax } from "./simulator.mjs";

const syntheticRtcInput = {
  csts: [
    { cst: "000", descricao: "Tributação integral", indGIbsCbs: true, validFrom: "2026-01-01", validTo: "9999-12-31" },
    { cst: "200", descricao: "Alíquota zero ou reduzida", indGIbsCbs: true, indGRed: true, validFrom: "2026-01-01", validTo: "9999-12-31" },
    { cst: "510", descricao: "Diferimento", indGIbsCbs: true, indGDif: true, validFrom: "2026-01-01", validTo: "9999-12-31" },
    { cst: "550", descricao: "Suspensão", indGIbsCbs: false, validFrom: "2026-01-01", validTo: "9999-12-31" },
    { cst: "800", descricao: "Crédito presumido", indGIbsCbs: true, indGCredPres: true, validFrom: "2026-01-01", validTo: "9999-12-31" },
  ],
  classtribs: [
    { cst: "000", cClassTrib: "000001", nome: "Tributação integral padrão", lc214: "Art. 4º", reducaoIbs: 0, reducaoCbs: 0, indNfe: true, indNfce: true, validFrom: "2026-01-01", validTo: "9999-12-31" },
    { cst: "200", cClassTrib: "200003", nome: "Cesta Básica Nacional", lc214: "Anexo I", reducaoIbs: 100, reducaoCbs: 100, indNfe: true, indNfce: true, validFrom: "2026-01-01", validTo: "9999-12-31" },
    { cst: "200", cClassTrib: "200028", nome: "Redução 60% higiene/limpeza", lc214: "Anexo VIII", reducaoIbs: 60, reducaoCbs: 60, indNfe: true, indNfce: true, validFrom: "2026-01-01", validTo: "9999-12-31" },
    { cst: "510", cClassTrib: "510001", nome: "Diferimento insumos", lc214: "LC 214/25", indNfe: true, indNfce: false, validFrom: "2026-01-01", validTo: "9999-12-31" },
    { cst: "550", cClassTrib: "550001", nome: "Suspensão regime aduaneiro", lc214: "Art. 82", indNfe: true, indNfce: false, validFrom: "2026-01-01", validTo: "2026-12-31" },
  ],
};

test("RTC: importação versionada SHA-256 de CST e cClassTrib + validação de compatibilidade e vigência", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-rtc-"));
  try {
    const imported = await importRtcCatalog(syntheticRtcInput, { version: "IT-TEST-1", source: "Sintético" }, dir);
    assert.equal(imported.snapshot.cstCount, 5);
    assert.equal(imported.snapshot.cClassTribCount, 5);
    assert.match(imported.snapshot.sha256, /^[a-f0-9]{64}$/);

    const loaded = await loadLocalRtcCatalog(dir);
    assert.equal(loaded.snapshot.sha256, imported.snapshot.sha256);
    assert.equal((await listRtcVersions(dir)).length, 1);

    const ok = validateCstAndClassTrib(loaded.catalog, "200", "200003", "2026-12-09", "NFE");
    assert.equal(ok.valid, true);

    const badPrefix = validateCstAndClassTrib(loaded.catalog, "200", "000001", "2026-12-09", "NFE");
    assert.equal(badPrefix.valid, false);

    const badDoc = validateCstAndClassTrib(loaded.catalog, "510", "510001", "2026-12-09", "NFCE");
    assert.equal(badDoc.valid, false);

    const expired = validateCstAndClassTrib(loaded.catalog, "550", "550001", "2027-01-15", "NFE");
    assert.equal(expired.valid, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("Simulador: precisão monetária exata (BigInt), tributação integral, alíquota zero, redução, diferimento e crédito presumido", () => {
  // Precisão monetária sem erro de ponto flutuante (0.10 + 0.20 === 0.30)
  assert.equal(formatScaled(parseDecimalScaled("0.10", "a") + parseDecimalScaled("0.20", "b"), 2), "0.30");

  // Tributação integral — Vigência 2026 (0,1% IBS UF + 0,9% CBS)
  const integral2026 = simulateReformaTax({
    valorUnitario: "100.00",
    quantidade: "2",
    desconto: "10.00",
    acrescimos: "10.00",
    referenceDate: "2026-12-09",
    regime: "lucro_real",
    cstIbsCbs: "000",
    cClassTrib: "000001",
  });
  assert.equal(integral2026.bloqueado, false);
  assert.equal(integral2026.resultado.baseCalculo, "200.00");
  assert.equal(integral2026.resultado.valorIbsEstadual, "0.20");
  assert.equal(integral2026.resultado.valorCbs, "1.80");
  assert.equal(integral2026.resultado.totalTributosIbsCbs, "2.00");

  // Alíquota zero (redução 100%)
  const zero = simulateReformaTax({
    valorUnitario: "150.00",
    quantidade: "1",
    referenceDate: "2026-12-09",
    regime: "lucro_real",
    cstIbsCbs: "200",
    cClassTrib: "200003",
    reducaoIbsPercentual: "100",
    reducaoCbsPercentual: "100",
  });
  assert.equal(zero.bloqueado, false);
  assert.equal(zero.resultado.totalTributosIbsCbs, "0.00");

  // Redução de 60%
  const red60 = simulateReformaTax({
    valorUnitario: "1000.00",
    quantidade: "1",
    referenceDate: "2027-03-01",
    regime: "lucro_presumido",
    cstIbsCbs: "200",
    cClassTrib: "200028",
    aliquotaIbsEstadual: "10.00",
    aliquotaIbsMunicipal: "0.00",
    aliquotaCbs: "8.00",
    reducaoIbsPercentual: "60",
    reducaoCbsPercentual: "60",
  });
  assert.equal(red60.bloqueado, false);
  assert.equal(red60.resultado.aliquotaEfetivaIbsEstadual, "4.0000");
  assert.equal(red60.resultado.aliquotaEfetivaCbs, "3.2000");
  assert.equal(red60.resultado.valorIbsEstadual, "40.00");
  assert.equal(red60.resultado.valorCbs, "32.00");

  // Diferimento 50% + Crédito presumido 1%
  const difCred = simulateReformaTax({
    valorUnitario: "1000.00",
    quantidade: "1",
    referenceDate: "2027-06-01",
    regime: "lucro_real",
    cstIbsCbs: "510",
    cClassTrib: "510001",
    aliquotaIbsEstadual: "10.00",
    aliquotaIbsMunicipal: "0.00",
    aliquotaCbs: "10.00",
    diferimentoPercentual: "50",
    creditoPresumidoPercentual: "1",
  });
  assert.equal(difCred.bloqueado, false);
  assert.equal(difCred.resultado.valorDiferido, "100.00");
  assert.equal(difCred.resultado.valorCreditoPresumido, "10.00");
  assert.equal(difCred.resultado.totalTributosIbsCbs, "90.00");
});

test("Simulador e Cronograma: Simples Nacional vs. Regime Regular, vigência 2027 bloqueada sem alíquota oficial e transição 2029–2033", () => {
  const simples = simulateReformaTax({
    valorUnitario: "500.00",
    quantidade: "1",
    referenceDate: "2026-12-09",
    regime: "simples_nacional",
    cstIbsCbs: "000",
    cClassTrib: "000001",
  });
  assert.equal(simples.bloqueado, false);
  assert.equal(simples.resultado.totalTributosIbsCbs, "0.00");

  const simplesRegular = simulateReformaTax({
    valorUnitario: "500.00",
    quantidade: "1",
    referenceDate: "2026-12-09",
    regime: "simples_nacional_regular_ibscbs",
    cstIbsCbs: "000",
    cClassTrib: "000001",
  });
  assert.equal(simplesRegular.bloqueado, false);
  assert.equal(simplesRegular.resultado.totalTributosIbsCbs, "5.00");

  // Vigência 2027 sem informar CBS oficial deve bloquear o cálculo conclusivo (nunca inventar alíquota)
  const blocked2027 = simulateReformaTax({
    valorUnitario: "100.00",
    quantidade: "1",
    referenceDate: "2027-01-10",
    regime: "lucro_real",
    cstIbsCbs: "000",
    cClassTrib: "000001",
  });
  assert.equal(blocked2027.bloqueado, true);
  assert.ok(blocked2027.pendencias.some((p) => p.includes("CBS")));

  assert.equal(getTransitionStage("2029-05-01").periodo, "2029 a 2032");
  assert.equal(getTransitionStage("2033-01-01").periodo, "2033");
});

test("Auditoria Reforma Tributária: regras conflitantes, fonte indisponível e classificação parcial", () => {
  const ncmCat = { entries: [{ code: "01012100", description: "Cavalo", validFrom: "2026-01-01", validTo: "9999-12-31", act: "Ato" }] };

  const conflict = evaluateReformaAudit({
    product: { id: "1", ncm: "01012100", cstIbsCbs: "000", cClassTrib: "000001" },
    rtcCatalog: syntheticRtcInput,
    ncmCatalog: ncmCat,
    conflictingRules: true,
  });
  assert.equal(conflict.classificacao, "conflito_referencias");

  const noSource = evaluateReformaAudit({
    product: { id: "1", ncm: "01012100", cstIbsCbs: "000", cClassTrib: "000001" },
    rtcCatalog: null,
    ncmCatalog: ncmCat,
  });
  assert.equal(noSource.classificacao, "fonte_indisponivel");

  const ok = evaluateReformaAudit({
    product: { id: "1", ncm: "01012100", cstIbsCbs: "000", cClassTrib: "000001" },
    rtcCatalog: syntheticRtcInput,
    ncmCatalog: ncmCat,
    referenceDate: "2026-12-09",
  });
  assert.equal(ok.classificacao, "sem_divergencias_campos_avaliados");
  assert.equal(ok.autorizaEscritaAnsg, false);
});

test("Regime fiscal por CRT, CNPJ e vigência: não presumir opção híbrida ou Lucro Real", async () => {
  const { resolveFiscalRegime, validateFiscalConfirmation, selectiveTaxReview } = await import("./fiscal-regime.mjs");
  const base = { crtAnsg: "1", cnpj: "12345678000190" };
  assert.equal(resolveFiscalRegime(base, null, "2026-12-11").regime, "simples_nacional");
  assert.equal(resolveFiscalRegime(base, null, "2027-01-01").regime, null);
  assert.equal(resolveFiscalRegime({ ...base, crtAnsg: "3" }, null, "2027-01-01").regime, null);
  const confirmation = validateFiscalConfirmation(base, { regime: "simples_nacional_regular_ibscbs", validFrom: "2027-01-01", validTo: "2027-06-30" });
  assert.equal(resolveFiscalRegime(base, confirmation, "2027-03-01").regime, "simples_nacional_regular_ibscbs");
  assert.equal(resolveFiscalRegime(base, confirmation, "2027-07-01").regime, null);
  assert.equal(resolveFiscalRegime({ ...base, cnpj: "12345678000270" }, confirmation, "2027-03-01").regime, null);
  assert.throws(() => validateFiscalConfirmation(base, { regime: "lucro_real", validFrom: "2027-01-01", validTo: "2027-06-30" }), /incompatível/);
  assert.throws(() => validateFiscalConfirmation(base, { regime: "simples_nacional_regular_ibscbs", validFrom: "2026-12-01", validTo: "2027-06-30" }), /2027/);
  assert.equal(selectiveTaxReview("2026-12-11","22021000").aplicavel, false);
  assert.equal(selectiveTaxReview("2027-01-01","22021000").categoria, "bebidas_acucaradas");
  assert.equal(selectiveTaxReview("2027-01-01","22021000").aplicavel, null);
  assert.equal(selectiveTaxReview("2027-01-01","88026000").status, "ncm_nao_listado_no_anexo_xvii");
  assert.equal(selectiveTaxReview("2027-01-01","39232190").status, "ncm_nao_listado_no_anexo_xvii");
  const unknown = evaluateReformaAudit({ product: { id: "1", ncm: "01012100", cstIbsCbs: "000", cClassTrib: "000001" }, rtcCatalog: syntheticRtcInput, ncmCatalog: { entries: [{ code: "01012100" }] }, companyRegime: "nao_confirmado", referenceDate: "2027-01-01" });
  assert.equal(unknown.regime.id, "nao_confirmado");
  assert.ok(unknown.issues.some(i => i.campo === "Regime tributário"));
});

test("Motor Nereus por Regime Tributário: MEI, Simples DAS 2026/2027+, Simples Híbrido e Lucro Real/Presumido", async () => {
  const { resolveCompanyRegimePolicy, resolveRuleForProduct } = await import("./nereus-config-trib.mjs");
  const mapaCst = new Map([
    ["000", { id_cst_ibs_cbs: "1", cst: "000", descricao: "Tributação integral" }],
    ["200", { id_cst_ibs_cbs: "4", cst: "200", descricao: "Alíquota reduzida" }],
    ["410", { id_cst_ibs_cbs: "9", cst: "410", descricao: "Imunidade e não incidência" }],
  ]);
  const mapaCt = new Map([
    ["000001", { id_classtrib: "1", cst: "000", classtrib: "000001", nome_classtrib: "Tributação integral", lc_214_25: "LC 214/2025", p_red_ibs: 0, p_red_cbs: 0 }],
    ["200003", { id_classtrib: "14", cst: "200", classtrib: "200003", nome_classtrib: "Cesta Básica Nacional", lc_214_25: "ART. 125", p_red_ibs: 100, p_red_cbs: 100 }],
    ["410029", { id_classtrib: "94", cst: "410", classtrib: "410029", nome_classtrib: "Não incidência", lc_214_25: "LC 214/2025", p_red_ibs: 100, p_red_cbs: 100 }],
    ["410031", { id_classtrib: "95", cst: "410", classtrib: "410031", nome_classtrib: "Período anterior à incidência", lc_214_25: "LC 214/2025", p_red_ibs: 100, p_red_cbs: 100 }],
  ]);

  // 1. MEI (CRT 4): dispensa SIMEI e bloqueio de grades
  const mei = resolveCompanyRegimePolicy({ crt: "4", cnpj: "13434511000163", referenceDate: "2026-12-15" });
  assert.equal(mei.estrategia, "mei_dispensa");
  assert.equal(mei.permiteAtualizarGrades, false);
  const meiRule = resolveRuleForProduct({ ncm: "10063021", cstAtual: "102", regimePolicy: mei, mapaCst, mapaCt });
  assert.equal(meiRule.cst, "410");
  assert.equal(meiRule.classtrib, "410029");

  // 2. Simples Nacional (CRT 0 Nereus) em 2026: dispensa ano-teste (410/410031), sem grades
  const sn2026 = resolveCompanyRegimePolicy({ crt: "0", opcaoPeloSimples: true, cnpj: "13434511000163", referenceDate: "2026-12-15" });
  assert.equal(sn2026.regimeId, "simples_nacional");
  assert.equal(sn2026.estrategia, "simples_2026_dispensa");
  assert.equal(sn2026.permiteAtualizarGrades, false);
  const sn2026Rule = resolveRuleForProduct({ ncm: "39232190", cstAtual: "102", regimePolicy: sn2026, mapaCst, mapaCt });
  assert.equal(sn2026Rule.cst, "410");
  assert.equal(sn2026Rule.classtrib, "410031");

  // 3. Simples Nacional (DAS) em 2027+: segregação por NCM (ex.: arroz 10063021 -> 200/200003), sem destacar fora do DAS
  const sn2027 = resolveCompanyRegimePolicy({ crt: "0", opcaoPeloSimples: true, cnpj: "13434511000163", referenceDate: "2027-01-15" });
  assert.equal(sn2027.estrategia, "simples_2027_das");
  assert.equal(sn2027.permiteAtualizarGrades, false);
  const sn2027Cesta = resolveRuleForProduct({ ncm: "10063021", cstAtual: "102", regimePolicy: sn2027, mapaCst, mapaCt });
  assert.equal(sn2027Cesta.cst, "200");
  assert.equal(sn2027Cesta.classtrib, "200003");

  // 4. Simples Híbrido (Opção Regular IBS/CBS) e Lucro Real: permite grades e aplica regras integrais + anexos
  const hibrido = resolveCompanyRegimePolicy({ crt: "1", cnpj: "13434511000163", referenceDate: "2027-01-15", regimeOverride: "simples_nacional_regular_ibscbs" });
  assert.equal(hibrido.estrategia, "regime_regular");
  assert.equal(hibrido.permiteAtualizarGrades, true);

  const real = resolveCompanyRegimePolicy({ crt: "3", cnpj: "13434511000163", referenceDate: "2026-12-15", regimeOverride: "lucro_real" });
  assert.equal(real.estrategia, "regime_regular");
  assert.equal(real.permiteAtualizarGrades, true);
  const realIntegral = resolveRuleForProduct({ ncm: "39232190", cstAtual: "00", regimePolicy: real, mapaCst, mapaCt });
  assert.equal(realIntegral.cst, "000");
  assert.equal(realIntegral.classtrib, "000001");
});
