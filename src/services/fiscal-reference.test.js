import test from "node:test";
import assert from "node:assert/strict";
import { parseNcmCatalog, searchNcm, inspectFiscalCodes } from "./fiscal-reference.ts";

// Dados sintéticos; não são tabela tributária nem recomendação de enquadramento.
const item = { Codigo: "0101.21.00", Descricao: "Mercadoria fictícia", Data_Inicio: "01/01/2026", Data_Fim: "31/12/9999", Tipo_Ato_Ini: "Ato teste", Numero_Ato_Ini: "1", Ano_Ato_Ini: "2026" };
const root = rows => ({ Data_Ultima_Atualizacao_NCM: "Vigente em 01/01/2026", Ato: "Ato fictício", Nomenclaturas: rows });
test("preserva zeros, vigência e exclui níveis intermediários", () => {
  const catalog = parseNcmCatalog(root([{...item, Codigo:"01"}, item]));
  assert.equal(catalog.entries.length, 1);
  assert.equal(catalog.entries[0].code, "01012100");
  assert.equal(catalog.entries[0].validFrom, "2026-01-01");
  assert.equal(catalog.entries[0].act, "Ato teste 1 2026");
  assert.equal(searchNcm(catalog, "0101.21.00").length, 1);
  assert.equal(searchNcm(catalog, "ficticia").length, 1);
  assert.equal(searchNcm(catalog, "").length, 0);
});
test("recusa formato, duplicidade, datas inválidas e tabela vazia", () => {
  for (const rows of [[], [item,item], [{...item,Codigo:"INVALIDO"}], [{...item,Data_Inicio:"31/02/2026"}], [{...item,Data_Fim:"31/12/2025"}]]) {
    assert.throws(() => parseNcmCatalog(root(rows)));
  }
});
test("GTIN é apenas validação estrutural e ausência não é dispensa", () => {
  assert.equal(inspectFiscalCodes("","", "").barcode, "ausente");
  assert.equal(inspectFiscalCodes("4006381333931","", "").barcode, "digito_valido");
  assert.equal(inspectFiscalCodes("4006381333932","", "").barcode, "digito_invalido");
  assert.equal(inspectFiscalCodes("00000000","", "").barcode, "formato_invalido");
});
test("CST e cClassTrib: prefixo não equivale a enquadramento", () => {
  assert.equal(inspectFiscalCodes("", "000", "000001").rtc, "prefixo_compativel");
  assert.equal(inspectFiscalCodes("", "200", "000001").rtc, "prefixo_incompativel");
  assert.equal(inspectFiscalCodes("", "00", "000001").rtc, "incompleto_ou_invalido");
  assert.equal(inspectFiscalCodes("", "", "").rtc, "ausente");
});
