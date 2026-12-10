import assert from "node:assert/strict";
import test from "node:test";

import { createAnsgTransactionalExecutor } from "./ansg-writer.mjs";
import { normalizeNullableBigIntId, normalizePositiveBigIntId } from "./ids.mjs";
import { createProposal } from "./proposals.mjs";

test("normaliza identificadores BIGINT positivos sem conversão numérica com perda de precisão", () => {
  assert.equal(normalizePositiveBigIntId("00123", "Produto"), "123");
  assert.equal(normalizePositiveBigIntId(123, "Produto"), "123");
  assert.equal(normalizePositiveBigIntId("9223372036854775807", "Produto"), "9223372036854775807");
  assert.equal(normalizeNullableBigIntId(null), null);
  assert.equal(normalizeNullableBigIntId(""), null);
  assert.equal(normalizeNullableBigIntId("45"), "45");
});

test("rejeita NaN, identificadores sintéticos, decimais, zero e valores fora da faixa BIGINT", () => {
  for (const value of ["NaN", "CONSULTA_MANUAL", "CONSULTA", "EAN:7891234567895", "NCM:95030099", "", "0", "-1", "1.5", "9223372036854775808"]) {
    assert.throws(() => normalizePositiveBigIntId(value, "Produto"), /Identificador|Produto inválido/);
  }
  assert.throws(() => normalizePositiveBigIntId(Number.NaN, "Produto"), /Produto inválido/);
  assert.throws(() => normalizePositiveBigIntId(Number.MAX_SAFE_INTEGER + 1, "Produto"), /Produto inválido/);
});

test("não cria proposta fiscal para consultas manuais sem id_prod real do ANSG", async () => {
  await assert.rejects(
    createProposal({
      companyId: "1",
      productId: "CONSULTA_MANUAL",
      changes: [{ field: "ncm", table: "public.eq_prod", beforeValue: "", afterValue: "95030099" }],
    }),
    /Identificador do produto inválido/,
  );
  await assert.rejects(
    createProposal({
      companyId: "local",
      productId: "11",
      changes: [{ field: "ncm", table: "public.eq_prod", beforeValue: "", afterValue: "95030099" }],
    }),
    /Identificador da empresa inválido/,
  );
});

test("executor bloqueia IDs inválidos antes de abrir conexão ou enviar NaN ao PostgreSQL", async () => {
  const executor = createAnsgTransactionalExecutor(
    { host: "127.0.0.1", port: 5432, database: "ansg", user: "postgres", password: "not-used" },
    { authorizedFingerprint: "127.0.0.1:5432/ansg:1", authorizedClusterId: "1" },
  );

  await assert.rejects(executor.inspectGradeContext("NaN", "11"), /Identificador da empresa inválido/);
  await assert.rejects(executor.readCurrentProduct("1", "CONSULTA_MANUAL"), /Identificador do produto inválido/);
  await assert.rejects(
    executor.applyInTransaction({ companyId: "1", productId: "NaN", changes: [] }),
    /Identificador do produto inválido/,
  );
  await assert.rejects(
    executor.applyInTransaction({
      companyId: "1",
      productId: "11",
      revertGradeLines: [{ idGradeTribAliq: "NaN" }],
    }),
    /Identificador da linha da grade tributária inválido/,
  );
});
