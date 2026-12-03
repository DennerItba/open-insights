import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import test from "node:test";
import { importReviewedVersion, monitorArchiveSource, sha256 } from "./fiscal-archive.js";

const key = generateKeyPairSync("ed25519");
const companyId = randomUUID();
const sourceId = randomUUID();
const documentUrl = "https://www.planalto.gov.br/ccivil_03/fixture-teste.html";
const scope = { companyId, sourceId };
const content = "Conteúdo sintético de teste; não é legislação.";

function proof(manifest) {
  const bytes = Buffer.from(JSON.stringify(manifest));
  return {
    bytes,
    signatureText: sign(null, bytes, key.privateKey).toString("base64"),
    publicKeyPem: key.publicKey.export({ type: "spki", format: "pem" }),
  };
}

function fixture() {
  const source = { url: documentUrl, access_mode: "monitor_url" };
  const docs = new Map();
  const versions = [];
  const alerts = new Map();
  let check;
  const adapter = {
    getCheck: async () => check,
    saveCheck: async (value) => { check = { url: value.url, sha256: value.sha256, failure_open: value.failed }; },
    hasArchivedHash: async (url, hash) => versions.some((row) => row.document_url === url && row.sha256 === hash),
    alert: async (key, kind) => { alerts.set(key, kind); },
    findVersion: async (series, version) => versions.find((row) => row.series === series && row.version === version),
    findHead: async (series) => versions.filter((row) => row.series === series).at(-1),
    findLegalDocument: async (id) => docs.get(id),
    insertVersion: async ({ review, head, snapshot, change }) => {
      const m = review.manifest;
      const id = randomUUID();
      versions.push({
        id, series: m.series, category: m.category, version: m.version, event: m.event, change,
        legal_document_id: m.legalDocumentId, valid_from: m.validFrom, valid_to: m.validTo,
        manifest_sha256: review.fingerprint, sha256: snapshot.sha256, document_url: m.documentUrl,
        previous_id: head?.id ?? null, ordinal: (head?.ordinal ?? 0) + 1, content: snapshot.bytes.toString(),
      });
      return id;
    },
  };
  return {
    versions, alerts, source, docs,
    store: { withSource: async (ids, callback) => {
      assert.equal(ids.companyId, companyId);
      assert.equal(ids.sourceId, sourceId);
      return callback(adapter, source);
    } },
    review(input = {}, body = content) {
      const manifest = {
        ...scope, legalDocumentId: randomUUID(), series: "teste-legislacao", category: "legislacao",
        version: "1", previousVersion: null, event: "publicacao", validFrom: "2027-01-01",
        validTo: null, documentUrl, legalReference: "FIXTURE DE TESTE", sha256: sha256(body), ...input,
      };
      docs.set(manifest.legalDocumentId, {
        is_example: false, url: manifest.documentUrl, reference: manifest.legalReference,
        content_hash: manifest.sha256, created_by: randomUUID(), verified_by: randomUUID(),
        verified_at: "2027-01-01T00:00:00Z",
      });
      return manifest;
    },
  };
}

function fetched(body = content) {
  return async (_url, options) => {
    assert.equal(options.redirect, "manual");
    assert.equal(options.credentials, "omit");
    return new Response(body, { headers: { "content-type": "text/html" } });
  };
}

async function noFetch() {
  assert.fail("A operação não deveria consultar a rede.");
}

test("reimporta idempotentemente sem baixar nem alertar de novo; metadados conflitantes são rejeitados", async () => {
  const db = fixture();
  const manifest = db.review();
  const first = await importReviewedVersion(db.store, proof(manifest), fetched());
  assert.equal(first.change, "nova");
  const reordered = Object.fromEntries(Object.entries(manifest).reverse());
  assert.deepEqual(await importReviewedVersion(db.store, proof(reordered), noFetch), {
    state: "ja_importada", id: first.id,
  });
  await assert.rejects(importReviewedVersion(db.store, proof({ ...manifest, validTo: "2027-12-31" }), noFetch), /outros metadados/);
  assert.equal(db.versions.length, 1);
  assert.equal(db.alerts.size, 1);
});

test("registra diferenças e revogação assinada sem alterar as versões anteriores", async () => {
  const db = fixture();
  await importReviewedVersion(db.store, proof(db.review()), fetched());
  const original = { ...db.versions[0] };
  const changed = "Versão sintética diferente";
  const update = db.review({ version: "2", previousVersion: "1", validFrom: "2027-02-01" }, changed);
  assert.equal((await importReviewedVersion(db.store, proof(update), fetched(changed))).change, "conteudo");
  const act = "Ato revogador sintético";
  const revoke = db.review({ version: "3", previousVersion: "2", event: "revogacao", validFrom: "2027-07-01" }, act);
  await assert.rejects(importReviewedVersion(db.store, proof({ ...revoke, previousVersion: "1" }), noFetch), /última versão/);
  assert.equal((await importReviewedVersion(db.store, proof(revoke), fetched(act))).change, "revogacao");
  assert.deepEqual(db.versions[0], original);
  assert.equal(db.versions[2].previous_id, db.versions[1].id);
  assert.equal(db.versions[2].valid_from, "2027-07-01");
  assert.equal([...db.alerts.values()].filter((kind) => kind === "acervo_revogacao_confirmada").length, 1);
});

test("rejeita origens não verificáveis, redirecionamento, hash divergente e exemplo", async () => {
  const db = fixture();
  for (const url of ["https://www.planalto.gov.br.exemplo.test/ccivil_03/a", "http://www.planalto.gov.br/ccivil_03/a", "https://www.gov.br/outro/a"]) {
    await assert.rejects(importReviewedVersion(db.store, proof(db.review({ documentUrl: url })), noFetch), /origem_nao_permitida/);
  }
  const manifest = db.review();
  await assert.rejects(importReviewedVersion(db.store, proof(manifest), async () => new Response(null, {
    status: 302, headers: { location: "https://exemplo.test" },
  })), /resposta_http/);
  await assert.rejects(importReviewedVersion(db.store, proof(manifest), fetched("Conteúdo diferente")), /hash revisado/);
  db.docs.get(manifest.legalDocumentId).is_example = true;
  await assert.rejects(importReviewedVersion(db.store, proof(manifest), noFetch), /não está verificado/);
  assert.equal(db.versions.length, 0);
  assert.equal(db.alerts.size, 0);
});

test("rejeita manifesto adulterado ou com campo de conteúdo gerado", async () => {
  const db = fixture();
  const manifest = db.review();
  const signed = proof(manifest);
  await assert.rejects(async () => importReviewedVersion(db.store, {
    ...signed, bytes: Buffer.from(JSON.stringify({ ...manifest, version: "adulterada" })),
  }, noFetch), /Assinatura/);
  await assert.rejects(async () => importReviewedVersion(db.store, proof({ ...manifest, content: "texto de IA" }), noFetch), /content/);
});

test("monitor deduplica publicações, diferenças e falhas contínuas e não promove conteúdo sozinho", async () => {
  const db = fixture();
  const offline = async () => { throw new Error("falha sintética"); };
  await monitorArchiveSource(db.store, scope, fetched());
  await monitorArchiveSource(db.store, scope, fetched());
  assert.equal((await monitorArchiveSource(db.store, scope, fetched("novo"))).state, "alterado");
  await monitorArchiveSource(db.store, scope, fetched("novo"));
  assert.equal((await monitorArchiveSource(db.store, scope, offline)).state, "indisponivel");
  await monitorArchiveSource(db.store, scope, offline);
  await monitorArchiveSource(db.store, scope, fetched("novo"));
  await monitorArchiveSource(db.store, scope, offline);
  assert.deepEqual([...db.alerts.values()], [
    "acervo_publicacao_detectada", "acervo_diferenca_detectada", "acervo_falha_sincronizacao", "acervo_falha_sincronizacao",
  ]);
  assert.equal(db.versions.length, 0);
});
