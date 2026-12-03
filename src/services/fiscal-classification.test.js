import assert from "node:assert/strict";
import test from "node:test";

import { archiveImpact, compareFiscalDates, createClassificationDraft, evaluateClassification, validGtin } from "./fiscal-classification.ts";

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const company = { id: id(1), uf: "SP", regime: "normal" };
const hash = "a".repeat(64);
const product = {
  id: id(2), company_id: company.id, description: "Fixture", ncm: "12345678", cest: "1234567",
  gtin: "7894900011517", origem: "0", fiscal: { classe: "cadastro" }, synced_at: "2027-12-15T00:00:00Z",
};
const context = { id: id(3), company_id: company.id, product_id: product.id, context: { operacao: "interna" }, fiscal: {}, synced_at: product.synced_at };
const subject = { product, contexts: [context] };
const publication = {
  id: id(4), company_id: company.id, source_id: id(5), previous_id: null, event: "publicacao",
  series: "fixture", version: "1", valid_from: "2027-01-01", valid_to: null, legal_reference: "Ato fictício de teste",
  document_url: "https://example.invalid/ato", sha256: hash,
};
const document = {
  id: id(6), company_id: company.id, source_id: publication.source_id, url: publication.document_url,
  reference: publication.legal_reference, content_hash: hash, created_by: id(7), verified_by: id(8),
  verified_at: "2026-12-02T00:00:00Z", is_example: false,
};
const scope = { schemaVersion: 1, archiveVersionId: publication.id, priority: 1, when: { "empresa.uf": ["SP"], "contexto.operacao": ["interna"] }, exceptWhen: [] };
const rule = {
  id: id(9), company_id: company.id, code: "fixture", version: 1, tax: "tributo_teste", scope,
  outputs: { "produto.fiscal.classe": "esperada" }, status: "aprovada", valid_from: "2027-02-01", valid_to: "2027-12-31",
  document_id: document.id, justification: "Fundamento fictício para testar rastreabilidade.",
  created_by: id(7), approved_by: id(8), approved_at: "2026-12-03T00:00:00Z",
};
const catalog = { company, rules: [rule], documents: [document], archive: [publication] };
const date = "2027-12-20";
const run = (changes = {}, item = subject, on = date) => evaluateClassification({ ...catalog, ...changes }, item, on);

 test("cruza vigência da regra e da publicação, com fim inclusivo", () => {
  assert.equal(run({}, subject, "2027-01-31").status, "sem_regra");
  assert.equal(run({}, subject, "2027-02-01").status, "divergente");
  assert.equal(run({}, subject, "2027-12-31").status, "divergente");
  assert.equal(run({}, subject, "2028-01-01").status, "sem_regra");
  assert.equal(run({ archive: [{ ...publication, valid_to: "2027-11-30" }] }).status, "sem_regra");
});

test("revogação oficial só retira o enquadramento a partir da data de efeito", () => {
  const revocation = { ...publication, id: id(10), version: "2", previous_id: publication.id, event: "revogacao", valid_from: date };
  const updates = { archive: [publication, revocation], rules: [{ ...rule, status: "revogada" }] };
  const before = run(updates, subject, "2027-12-19");
  const after = run(updates);
  assert.equal(before.status, "divergente");
  assert.equal(before.decisions[0].evidence[0].revocation.id, revocation.id);
  assert.equal(after.status, "sem_regra");
  assert.equal(compareFiscalDates(before, after).length, 1);
  assert.equal(archiveImpact({ ...catalog, ...updates }, subject, revocation), "possivel_impacto");
  assert.equal(run({ rules: updates.rules }).status, "bloqueada");
});

test("associa publicação posterior somente com regras mapeadas e diferença decidida", () => {
  const next = { ...publication, id: id(13), version: "2", previous_id: publication.id,
    valid_from: date, sha256: "b".repeat(64), document_url: "https://example.invalid/revisao" };
  const nextDocument = { ...document, id: id(14), url: next.document_url, content_hash: next.sha256 };
  const nextRule = { ...rule, id: id(15), version: 2, document_id: nextDocument.id, valid_from: date,
    scope: { ...scope, archiveVersionId: next.id }, outputs: { "produto.fiscal.classe": "nova" } };
  const history = { ...catalog, archive: [publication, next], documents: [document, nextDocument],
    rules: [{ ...rule, valid_to: "2027-12-19" }, nextRule] };
  assert.equal(archiveImpact(history, subject, next), "possivel_impacto");
  assert.equal(archiveImpact({ ...history, rules: [rule] }, subject, next), "sem_mapeamento");
  assert.equal(archiveImpact({ ...history, rules: [rule, nextRule] }, subject, next), "indeterminado");
});

test("maior prioridade vence; exceção explícita libera a regra de menor prioridade", () => {
  const higher = { ...rule, id: id(11), code: "prioritaria", scope: { ...scope, priority: 2, exceptWhen: [{ "contexto.excecao": [true] }] }, outputs: { "produto.fiscal.classe": "prioritaria" } };
  const evaluate = (excecao) => run({ rules: [higher, rule] }, { product, contexts: [{ ...context, context: { ...context.context, excecao } }] });
  assert.equal(evaluate(false).decisions[0].expected, "prioritaria");
  assert.equal(evaluate(true).decisions[0].expected, "esperada");
  assert.equal(evaluate(undefined).status, "bloqueada");
});

test("empate, sobreposição de versão e conflito entre tributos não geram minuta", () => {
  const twin = { ...rule, id: id(11), code: "outra" };
  const tie = run({ rules: [rule, twin] });
  assert.match(tie.blockers.join(" "), /empate/);
  assert.equal(createClassificationDraft(subject, tie, date), null);
  const overlap = run({ rules: [rule, { ...twin, code: rule.code, version: 2, scope: { ...scope, priority: 4 } }] });
  assert.match(overlap.blockers.join(" "), /versões sobrepostas/);
  const conflict = run({ rules: [rule, { ...twin, tax: "outro_tributo", outputs: { "produto.fiscal.classe": "divergente" } }] });
  assert.match(conflict.blockers.join(" "), /incompatíveis/);
  const crossContext = run({}, { product, contexts: [context, { ...context, id: id(12), context: { operacao: "interestadual" } }] });
  assert.match(crossContext.blockers.join(" "), /consenso/);
});

test("valida formatos, bloqueia dados ausentes e não assume correspondência legal", () => {
  assert.equal(validGtin(product.gtin), true);
  assert.equal(validGtin("036000291452"), true);
  assert.equal(validGtin("7894900011518"), false);
  assert.equal(validGtin("00000000"), false);
  const missing = run({}, { product: { ...product, ncm: null, cest: "12", gtin: null, fiscal: {} }, contexts: [context] });
  for (const field of ["NCM", "CEST", "GTIN", "valor cadastrado"]) assert.ok(missing.blockers.some((reason) => reason.includes(field)));
  assert.equal(run({}, { product, contexts: [] }).status, "bloqueada");
  assert.equal(run({ documents: [{ ...document, content_hash: "b".repeat(64) }] }).status, "bloqueada");
  assert.equal(run({ rules: [{ ...rule, approved_by: rule.created_by }] }).status, "bloqueada");
  assert.throws(() => run({}, { ...subject, product: { ...product, company_id: id(99) } }), /escopo/);
});

test("exporta fundamentos revisáveis apenas no recorte atual e sem alterar a simulação", () => {
  const result = run();
  assert.equal(result.status, "divergente");
  assert.equal(createClassificationDraft(subject, result, "2027-12-19"), null);
  const draft = createClassificationDraft(subject, result, date);
  assert.equal(draft.executable, false);
  assert.equal(draft.differences[0].evidence[0].sha256, hash);
  assert.equal(draft.differences[0].evidence[0].legalReference, publication.legal_reference);
  assert.equal(product.fiscal.classe, "cadastro");
});
