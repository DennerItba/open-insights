import assert from "node:assert/strict";
import test from "node:test";

import {
  auditDfeXmlAgainstRules,
  buildEffectiveDfeContext,
  calculateNt2026008Values,
  DFE_RULES_CATALOG,
  evaluateRuleVigency,
} from "./dfe-rules.mjs";

test("Catálogo DF-e: contém todas as 13 regras oficiais (IDs 1..9 e 11..14)", () => {
  const ids = DFE_RULES_CATALOG.map((r) => r.id);
  assert.deepEqual(ids, [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14]);
});

test("Vigência por UF/data: diferencia vigente_ativa, vigencia_futura, inativa_uf e expirada", () => {
  const r14 = evaluateRuleVigency({ ativo: "SIM", dt_inicio: "2026-12-14", dt_final: "2100-12-31" }, "2026-12-16");
  assert.equal(r14.status, "vigente_ativa");
  assert.equal(r14.vigenteNaData, true);

  const r11em2026 = evaluateRuleVigency({ ativo: "SIM", dt_inicio: "2027-01-01", dt_final: "2100-12-31" }, "2026-12-16");
  assert.equal(r11em2026.status, "vigencia_futura");
  assert.equal(r11em2026.vigenteNaData, false);

  const r11em2027 = evaluateRuleVigency({ ativo: "SIM", dt_inicio: "2027-01-01", dt_final: "2100-12-31" }, "2027-01-01");
  assert.equal(r11em2027.status, "vigente_ativa");
  assert.equal(r11em2027.vigenteNaData, true);

  const inativa = evaluateRuleVigency({ ativo: "NAO", dt_inicio: "2026-01-05", dt_final: "2100-12-31" }, "2026-12-16");
  assert.equal(inativa.status, "inativa_uf");
  assert.equal(inativa.vigenteNaData, false);

  const expirada = evaluateRuleVigency({ ativo: "SIM", dt_inicio: "2025-01-01", dt_final: "2025-12-31" }, "2026-12-16");
  assert.equal(expirada.status, "expirada");
  assert.equal(expirada.vigenteNaData, false);
});

test("NT 2026.008 (IDs 11, 12, 13 e 14): calcula valor líquido sem tributos em 2026 sem somar por fora, e soma CBS/IBS UF/IBS Mun em 2027", () => {
  // Em 2026-12-16: Regra 14 ativa (vUnComLiq/vProdLiq/vProdLiqTot), Regras 11/12/13 ainda futuras
  const calc2026 = calculateNt2026008Values({
    referenceDate: "2026-12-16",
    quantidade: 10,
    valorUnitarioComercial: 100, // vProd = 1000
    desconto: 0,
    vIcms: 180,
    vPis: 16.5,
    vCofins: 76,
    aliqCbs: 0.9,
    aliqIbsUf: 0.1,
    aliqIbsMun: 0,
  });

  // 1000 - (180 + 16.5 + 76) = 727.50 -> vUnComLiq = 72.75
  assert.equal(calc2026.regrasAplicadas.regra14ValorLiquidoSemTributos, true);
  assert.equal(calc2026.regrasAplicadas.regra11SomaCbsPorFora, false);
  assert.equal(calc2026.totais.vProdLiqTot, 727.5);
  assert.equal(calc2026.items[0].vUnComLiq, 72.75);
  assert.equal(calc2026.totais.vBCTot, 727.5);
  assert.equal(calc2026.totais.vCBSTot, 6.55);
  assert.equal(calc2026.totais.vIBSUFTot, 0.73);
  assert.equal(calc2026.totais.totalPorForaSomado, 0);
  assert.equal(calc2026.totais.vNFTot, 1000);
  assert.match(calc2026.xmlPreview, /<vUnComLiq>72\.7500<\/vUnComLiq>/);
  assert.match(calc2026.xmlPreview, /<vProdLiqTot>727\.50<\/vProdLiqTot>/);

  // Em 2027-01-01: Regras 11, 12, 13 e 14 todas vigentes -> soma CBS + IBS UF + IBS Mun por fora em vNFTot!
  const calc2027 = calculateNt2026008Values({
    referenceDate: "2027-01-01",
    quantidade: 10,
    valorUnitarioComercial: 100,
    vIcms: 180,
    vPis: 0,
    vCofins: 0,
    aliqCbs: 10,
    aliqIbsUf: 1,
    aliqIbsMun: 0.5,
  });

  // vProdLiq = 1000 - 180 = 820 -> vBC = 820 -> CBS = 82, IBS UF = 8.20, IBS Mun = 4.10 -> soma por fora = 94.30 -> vNFTot = 1094.30
  assert.equal(calc2027.regrasAplicadas.regra11SomaCbsPorFora, true);
  assert.equal(calc2027.regrasAplicadas.regra12SomaIbsUfPorFora, true);
  assert.equal(calc2027.regrasAplicadas.regra13SomaIbsMunPorFora, true);
  assert.equal(calc2027.totais.vProdLiqTot, 820);
  assert.equal(calc2027.totais.vCBSTot, 82);
  assert.equal(calc2027.totais.vIBSUFTot, 8.2);
  assert.equal(calc2027.totais.vIBSMunTot, 4.1);
  assert.equal(calc2027.totais.totalPorForaSomado, 94.3);
  assert.equal(calc2027.totais.vNFTot, 1094.3);
});

test("Auditor XML DF-e: valida todas as 13 regras (conforme e violações reais)", () => {
  const allActiveContext = buildEffectiveDfeContext(
    DFE_RULES_CATALOG.map((r) => ({ id: r.id, vigenteNaData: true })),
  );

  // 1) NFC-e (65) presencial com CNPJ destinatário (viola ID 4), pagamento cartão sem tpIntegra=1 (viola ID 7),
  //    cBenef ausente em CST 20 (viola ID 1), vICMS não excluído da BC PIS/COFINS (viola ID 2),
  //    combustível sem ICMS monofásico e sem gIBSCBSMono (viola IDs 3 e 9),
  //    CBS/IBS fora de vNFTot (viola IDs 11, 12, 13) e sem vUnComLiq/vProdLiq/vProdLiqTot (viola ID 14)
  const badNfceXml = `
    <NFe><infNFe>
      <ide><mod>65</mod><nNF>101</nNF><serie>1</serie><tpNF>1</tpNF><finNFe>1</finNFe><indPres>1</indPres></ide>
      <dest><CNPJ>13434511000163</CNPJ></dest>
      <det nItem="1">
        <prod><NCM>27101259</NCM><qCom>10</qCom><vProd>1000.00</vProd></prod>
        <imposto>
          <ICMS><ICMS20><CST>20</CST><vICMS>180.00</vICMS></ICMS20></ICMS>
          <PIS><PISAliq><vBC>1000.00</vBC></PISAliq></PIS>
          <COFINS><COFINSAliq><vBC>1000.00</vBC></COFINSAliq></COFINS>
          <IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib></IBSCBS>
        </imposto>
      </det>
      <total>
        <ICMSTot><vProd>1000.00</vProd><vNF>1000.00</vNF></ICMSTot>
        <IBSCBSTot><vCBS>80.00</vCBS><vIBSUF>10.00</vIBSUF><vIBSMun>5.00</vIBSMun></IBSCBSTot>
      </total>
      <pag><detPag><tPag>03</tPag><vPag>1000.00</vPag></detPag></pag>
    </infNFe></NFe>
  `;

  const badRes = auditDfeXmlAgainstRules(badNfceXml, {
    effectiveContext: allActiveContext,
    referenceDate: "2027-01-15",
  });
  const byId = new Map(badRes.findings.map((f) => [f.id, f]));
  assert.equal(byId.get(1).status, "violacao");
  assert.equal(byId.get(2).status, "violacao");
  assert.equal(byId.get(3).status, "violacao");
  assert.equal(byId.get(4).status, "violacao");
  assert.equal(byId.get(7).status, "violacao");
  assert.equal(byId.get(9).status, "violacao");
  assert.equal(byId.get(11).status, "violacao");
  assert.equal(byId.get(12).status, "violacao");
  assert.equal(byId.get(13).status, "violacao");
  assert.equal(byId.get(14).status, "violacao");

  // 2) NF-e (55) de devolução referenciando uma NFC-e (viola ID 6) e sem item referenciado (viola ID 8)
  const devXml = `
    <NFe><infNFe>
      <ide>
        <mod>55</mod><nNF>202</nNF><serie>1</serie><tpNF>1</tpNF><finNFe>4</finNFe>
        <NFref><refNFe>31261213434511000163650010000001011000001019</refNFe></NFref>
      </ide>
      <det nItem="1">
        <prod><NCM>48119090</NCM><qCom>2</qCom><vProd>200.00</vProd><vUnComLiq>82.00</vUnComLiq><vProdLiq>164.00</vProdLiq></prod>
        <imposto>
          <ICMS><ICMS00><CST>00</CST><vICMS>36.00</vICMS></ICMS00></ICMS>
          <PIS><PISAliq><vBC>164.00</vBC></PISAliq></PIS>
          <COFINS><COFINSAliq><vBC>164.00</vBC></COFINSAliq></COFINS>
          <IBSCBS><CST>000</CST><cClassTrib>000001</cClassTrib></IBSCBS>
        </imposto>
      </det>
      <total>
        <ICMSTot><vProd>200.00</vProd><vNF>200.00</vNF></ICMSTot>
        <IBSCBSTot><vCBS>16.40</vCBS><vIBSUF>1.64</vIBSUF><vIBSMun>0.82</vIBSMun></IBSCBSTot>
        <vProdLiqTot>164.00</vProdLiqTot>
        <vNFTot>218.86</vNFTot>
      </total>
    </infNFe></NFe>
  `;
  const devRes = auditDfeXmlAgainstRules(devXml, {
    effectiveContext: allActiveContext,
    referenceDate: "2027-01-15",
  });
  const devById = new Map(devRes.findings.map((f) => [f.id, f]));
  assert.equal(devById.get(2).status, "conforme");
  assert.equal(devById.get(4).status, "conforme");
  assert.equal(devById.get(5).status, "conforme");
  assert.equal(devById.get(6).status, "violacao");
  assert.equal(devById.get(8).status, "violacao");
  assert.equal(devById.get(11).status, "conforme");
  assert.equal(devById.get(12).status, "conforme");
  assert.equal(devById.get(13).status, "conforme");
  assert.equal(devById.get(14).status, "conforme");
});
