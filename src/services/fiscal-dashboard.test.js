import assert from "node:assert/strict";
import test from "node:test";

import { fiscalFeedLimit, fiscalFeeds, listFiscalCompanies } from "./fiscal-dashboard.ts";

const companyA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const companyB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const rowId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const date = "2026-01-01T12:00:00Z";
const signal = () => new AbortController().signal;
const fixtures = {
  sources: ["legal_sources", { name: "Fonte de teste", authority: "Teste", availability: "nao_verificado", last_checked_at: null }],
  pending: ["inconsistencies", { logical_field: "ncm", severity: "media", status: "aberta", message: "Pendência de teste", detected_at: date }],
  alerts: ["source_alerts", { kind: "teste", message: "Alerta de teste", created_at: date, acknowledged_at: null }],
  connectors: ["connectors", { name: "Conector de teste", environment: "homologacao", status: "aguardando", last_heartbeat_at: null }],
};

function mockDatabase(result) {
  const operations = [];
  const builder = {
    then(resolve, reject) {
      return Promise.resolve(result).then(resolve, reject);
    },
  };
  for (const method of ["select", "eq", "in", "order", "limit", "range", "abortSignal"]) {
    builder[method] = (...args) => {
      operations.push([method, ...args]);
      return builder;
    };
  }
  return {
    operations,
    database: {
      from(table) {
        operations.push(["from", table]);
        return builder;
      },
    },
  };
}

test("consulta as empresas visíveis pela sessão e projeta apenas id e nome", async () => {
  const { database, operations } = mockDatabase({
    data: [{ id: companyA, name: "Empresa de teste", cnpj: "não deve ser retornado" }],
    error: null,
  });
  assert.deepEqual(await listFiscalCompanies(database, signal()), [
    { id: companyA, name: "Empresa de teste" },
  ]);
  assert.deepEqual(operations.slice(0, 2), [["from", "companies"], ["select", "id,name"]]);
  const empty = mockDatabase({ data: [], error: null });
  assert.deepEqual(await listFiscalCompanies(empty.database, signal()), []);
});

for (const [feedName, [table, fixture]] of Object.entries(fixtures)) {
  test(`${table}: filtra pela empresa e limita os registros`, async () => {
    const row = { id: rowId, company_id: companyA, ...fixture };
    const { database, operations } = mockDatabase({ data: [row], error: null });
    const controllerSignal = signal();
    assert.deepEqual(await fiscalFeeds[feedName](database, companyA, controllerSignal), [row]);
    assert.deepEqual(operations[0], ["from", table]);
    const selectedColumns = operations.find(([method]) => method === "select")[1].split(",");
    assert.deepEqual(selectedColumns.toSorted(), Object.keys(row).toSorted());
    assert.deepEqual(operations.filter(([method]) => method === "eq"), [["eq", "company_id", companyA]]);
    assert.deepEqual(operations.filter(([method]) => method === "in"), feedName === "pending" ? [["in", "status", ["aberta", "em_proposta"]]] : []);
    assert.ok(operations.some(([method, value]) => method === "limit" && value === fiscalFeedLimit));
    assert.ok(operations.some(([method, value]) => method === "abortSignal" && value === controllerSignal));
  });

  test(`${table}: rejeita a resposta inteira se houver uma linha de outra empresa`, async () => {
    const { database } = mockDatabase({
      data: [
        { id: rowId, company_id: companyA, ...fixture },
        { id: rowId, company_id: companyB, ...fixture },
      ],
      error: null,
    });
    await assert.rejects(fiscalFeeds[feedName](database, companyA, signal()), /fora do escopo/);
  });
}

test("não confunde uma falha de consulta com uma lista vazia", async () => {
  const unavailable = mockDatabase({ data: null, error: { message: "detalhes internos" } });
  await assert.rejects(listFiscalCompanies(unavailable.database, signal()), {
    message: "Falha ao consultar empresas.",
  });
  await assert.rejects(fiscalFeeds.alerts(unavailable.database, companyA, signal()), {
    message: "Falha ao consultar dados fiscais.",
  });
  const empty = mockDatabase({ data: [], error: null });
  assert.deepEqual(await fiscalFeeds.alerts(empty.database, companyA, signal()), []);
});
