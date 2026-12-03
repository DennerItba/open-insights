import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import process from "node:process";
import test from "node:test";
import postgres from "postgres";
import {
  ansgEndpoint, discoverAnsg, fingerprintAnsgMapping, parseAnsgMapping, readAnsgBatch, validateAnsgMapping,
} from "./ansg-adapter.js";
import { syncAnsgBatch } from "./ansg-adapter-db.js";

const company = "10000000-0000-4000-8000-000000000001";
const connector = "10000000-0000-4000-8000-000000000002";
const fields = { description: "descricao", ncm: "ncm", cest: "cest", gtin: "ean" };
const mapping = parseAnsgMapping({ companyId: company, connectorId: connector, schema: "fiscal_teste", table: "produtos",
  primaryKey: ["empresa_id", "id"], tenantColumn: "empresa_id", tenantValue: "7", fields });
const endpoint = ansgEndpoint("postgres://worker@erp.test/erp_test");

function store({ denied = false } = {}) {
  const writes = [];
  return { writes, async state() {
    if (denied) throw new Error("sem vínculo");
    return { cursor: null, signature: "a".repeat(64), revision: "17" };
  }, async finish(scope, fingerprints, state, batch, failure) {
    writes.push({ scope, fingerprints, state, batch, failure });
    return { failure };
  } };
}

test("rejeita identificadores não permitidos e campos que reutilizam a chave da empresa", () => {
  for (const patch of [{ schema: "pg_catalog" }, { table: "produtos; select" },
      { primaryKey: ["id", "id"] }, { fields: { ...fields, gtin: "empresa_id" } }]) {
    assert.throws(() => parseAnsgMapping({ ...mapping, ...patch }), { code: "mapping_invalid" });
  }
  assert.throws(() => ansgEndpoint("postgres://worker@erp.test/erp_test?sslmode=disable"), { code: "connection_config" });
});

test("aprovação fixa empresa, conector, endpoint, chaves e escopo; trocar credencial não altera o hash", () => {
  const before = fingerprintAnsgMapping(mapping, endpoint);
  assert.deepEqual(before, fingerprintAnsgMapping(mapping, ansgEndpoint("postgres://other@ERP.TEST:5432/erp_test")));
  assert.notEqual(before.mappingHash, fingerprintAnsgMapping({ ...mapping, companyId: connector }, endpoint).mappingHash);
  assert.notEqual(before.mappingHash, fingerprintAnsgMapping({ ...mapping, connectorId: company }, endpoint).mappingHash);
  assert.notEqual(before.streamHash, fingerprintAnsgMapping({ ...mapping, tenantValue: "8" }, endpoint).streamHash);
  assert.notEqual(before.streamHash, fingerprintAnsgMapping(mapping, { ...endpoint, port: 5544 }).streamHash);
  assert.notEqual(before.mappingHash, fingerprintAnsgMapping({ ...mapping, fields: { ...fields, gtin: "gtin" } }, endpoint).mappingHash);
});

test("recusa a origem sem vínculo, e não manda produtos nem cursor em falhas ou divergência", async () => {
  const inactive = store({ denied: true });
  await assert.rejects(syncAnsgBatch(inactive, {}, mapping, endpoint, 5, () => assert.fail("origem acessada")), /sem vínculo/);
  for (const [read, expected] of [
    [() => { throw Object.assign(new Error("dado sensível"), { code: "ECONNREFUSED" }); }, "source_unavailable"],
    [() => ({ signature: "b".repeat(64), nextCursor: { after: ["x"] }, rows: [{ ncm: "x" }] }), "schema_drift"],
  ]) {
    const destination = store();
    assert.deepEqual(await syncAnsgBatch(destination, {}, mapping, endpoint, 5, read), { failure: expected });
    const [write] = destination.writes;
    assert.equal(write.failure, expected);
    assert.equal(write.batch, null);
    assert.equal(write.state.revision, "17");
  }
});

test("envia ao espelho apenas o lote validado com a revisão observada", async () => {
  const destination = store();
  const rows = [{ pk: { empresa_id: "7", id: "9007199254740993" }, gtin: "00001234567890" }];
  await syncAnsgBatch(destination, {}, mapping, endpoint, 1, (_sql, scope, address, options) => {
    assert.equal(scope.companyId, company);
    assert.equal(address.database, "erp_test");
    assert.equal(options.limit, 1);
    return { signature: options.signature, rows, nextCursor: null };
  });
  assert.equal(destination.writes[0].failure, null);
  assert.equal(destination.writes[0].batch.rows, rows);
  assert.equal(destination.writes[0].state.revision, "17");
});

const testUrl = process.env.FISCAL_ANSG_TEST_DATABASE_URL;
test("PostgreSQL descartável: descoberta, isolamento, cursor composto, atualização e deriva estrutural", { skip: !testUrl }, async () => {
  const sql = postgres(testUrl, { max: 1, prepare: false, connect_timeout: 5 });
  const schema = `ansg_test_${randomBytes(6).toString("hex")}`;
  const profile = { ...mapping, schema };
  const address = ansgEndpoint(testUrl);
  let created = false;
  try {
    await sql`create schema ${sql(schema)}`;
    created = true;
    const table = sql`${sql(schema)}.produtos`;
    await sql`create table ${table} (empresa_id integer not null, id bigint not null, descricao text, ncm text, cest text,
      ean text, primary key (empresa_id, id))`;
    await sql`insert into ${table} values (7, 9007199254740993, 'A1', '01234567', '0123456', '00001234567890'),
      (7, 9007199254740994, 'A2', null, null, null), (8, 9007199254740993, 'B1', null, null, null)`;
    const catalog = await discoverAnsg(sql, schema);
    assert.equal(catalog.tables[0].companyScope, "possivelmente_compartilhada");
    const { signature } = await validateAnsgMapping(sql, profile, address);
    assert.equal(catalog.tables[0].signature, signature);
    const first = await readAnsgBatch(sql, profile, address, { signature, cursor: null, limit: 1 });
    assert.deepEqual(first.rows.map(({ pk, gtin }) => [pk, gtin]), [
      [{ empresa_id: "7", id: "9007199254740993" }, "00001234567890"],
    ]);
    await sql`update ${table} set ncm = '00000001', cest = '0000002', ean = '00001234567891' where empresa_id = 7 and descricao = 'A1'`;
    await sql`insert into ${table} values (7, 9007199254740995, 'A3', null, null, null)`;
    const second = await readAnsgBatch(sql, profile, address, { signature, cursor: first.nextCursor, limit: 1 });
    assert.deepEqual(second.rows.map((item) => item.description), ["A2"]);
    assert.equal(second.nextCursor, null);
    const nextPass = await readAnsgBatch(sql, profile, address, { signature, cursor: null, limit: 3 });
    assert.deepEqual(nextPass.rows.map((item) => item.description), ["A1", "A2", "A3"]);
    assert.deepEqual([nextPass.rows[0].ncm, nextPass.rows[0].cest, nextPass.rows[0].gtin], ["00000001", "0000002", "00001234567891"]);
    const other = await readAnsgBatch(sql, { ...profile, tenantValue: "8" }, address, { signature, cursor: null, limit: 2 });
    assert.deepEqual(other.rows.map((item) => item.description), ["B1"]);
    const missing = await readAnsgBatch(sql, { ...profile, tenantValue: "9" }, address, { signature, cursor: null, limit: 2 });
    assert.deepEqual(missing.rows, []);
    await sql`alter table ${table} add column teste text`;
    await assert.rejects(readAnsgBatch(sql, profile, address, { signature, cursor: null, limit: 1 }), { code: "schema_drift" });
  } finally {
    try {
      if (created) await sql`drop schema ${sql(schema)} cascade`;
    } finally {
      await sql.end({ timeout: 5 });
    }
  }
});
