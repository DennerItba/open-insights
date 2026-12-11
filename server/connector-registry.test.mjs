import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createConnectorRegistry, createRegistryServer } from "./connector-registry.mjs";

const portalOrigin = "https://wdtechfiscal-five.vercel.app";
const tokenA = "a".repeat(64);
const tokenB = "b".repeat(64);
const hash = (s) => createHash("sha256").update(s).digest("hex");
const records = [
  { installationId: "a", companyCode: "CLIENTEA123", tokenHash: hash(tokenA), authorizedHostname: "a.example.test" },
  { installationId: "b", companyCode: "CLIENTEB123", tokenHash: hash(tokenB), authorizedHostname: "b.example.test" },
];
const heartbeatA = { installationId: "a", token: tokenA, publicUrl: "https://a.example.test" };
const heartbeatB = { installationId: "b", token: tokenB, publicUrl: "https://b.example.test" };

test("company lookup is independent, expires, and has no secrets", () => {
  let now = 1000;
  const r = createConnectorRegistry({ records, portalOrigin, clock: () => now });
  assert.equal(r.resolve("CLIENTEA123"), null);
  r.heartbeat(heartbeatA);
  r.heartbeat(heartbeatB);
  assert.deepEqual(r.resolve("CLIENTEA123"), { publicUrl: heartbeatA.publicUrl, expiresAt: 121000 });
  assert.equal(r.resolve("CLIENTEB123").publicUrl, heartbeatB.publicUrl);
  assert.throws(() => r.heartbeat({ ...heartbeatB, token: tokenA }));
  assert.throws(() => r.heartbeat({ ...heartbeatA, publicUrl: heartbeatB.publicUrl }));
  now = 121000;
  assert.equal(r.resolve("CLIENTEA123"), null);
  assert.equal(r.resolve("CLIENTEB123"), null);
});

test("duplicate enrollment rejected; revoked connector cannot announce", () => {
  assert.throws(() => createConnectorRegistry({ records: [records[0], { ...records[1], companyCode: records[0].companyCode }], portalOrigin }));
  const r = createConnectorRegistry({ records: [{ ...records[0], revoked: true }], portalOrigin });
  assert.throws(() => r.heartbeat(heartbeatA));
});

test("HTTP registry exposes only lease and rejects browser announcements and unauthorized origins", async () => {
  const server = createRegistryServer({ records, portalOrigin });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  const post = (route, body, origin) => fetch(base + route, {
    method: "POST", headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}) },
    body: JSON.stringify(body),
  });
  try {
    assert.equal((await post("/v1/resolve", { companyCode: "CLIENTEA123" }, portalOrigin)).status, 404);
    assert.equal((await post("/v1/heartbeat", heartbeatA, portalOrigin)).status, 403);
    assert.equal((await post("/v1/heartbeat", heartbeatA)).status, 200);
    const lookup = await post("/v1/resolve", { companyCode: "CLIENTEA123" }, portalOrigin);
    assert.equal(lookup.status, 200);
    assert.equal(lookup.headers.get("access-control-allow-origin"), portalOrigin);
    assert.deepEqual(Object.keys(await lookup.json()).sort(), ["expiresAt", "publicUrl"]);
    assert.equal((await post("/v1/resolve", { companyCode: "CLIENTEA123" }, "https://evil.example")).status, 403);
    assert.equal((await post("/v1/resolve", { companyCode: "CLIENTEB123" }, portalOrigin)).status, 404);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
