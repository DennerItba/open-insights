import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { acceptConnectorHeartbeat, resolveConnectorLease } from "./connector-lease.mjs";

const token = "a".repeat(64);
const record = { installationId: "installation-a", tokenHash: createHash("sha256").update(token).digest("hex"), authorizedHostname: "empresa.example.com" };
const heartbeat = { installationId: "installation-a", token, publicUrl: "https://empresa.example.com" };

test("heartbeat authenticated and expires without exposing token hash", () => {
  const updated = acceptConnectorHeartbeat(record, heartbeat, { now: 1000, leaseMs: 2000 });
  assert.deepEqual(resolveConnectorLease(updated, 2999), { publicUrl: heartbeat.publicUrl, expiresAt: 3000 });
  assert.equal(resolveConnectorLease(updated, 3000), null);
  assert.equal(resolveConnectorLease({ ...updated, revoked: true }, 1001), null);
});

test("rejects cross-installation, invalid token, and revoked connector", () => {
  assert.throws(() => acceptConnectorHeartbeat(record, { ...heartbeat, installationId: "installation-b" }));
  assert.throws(() => acceptConnectorHeartbeat(record, { ...heartbeat, token: "b".repeat(64) }));
  assert.throws(() => acceptConnectorHeartbeat({ ...record, revoked: true }, heartbeat));
});

test("rejects unexpected URLs and allows temporary tunnel only in explicit test mode", () => {
  for (const publicUrl of ["http://empresa.example.com", "https://empresa.example.com.evil.test", "https://user@empresa.example.com", "https://empresa.example.com/path", "https://empresa.example.com:8443", "https://123.trycloudflare.com.evil.test"]) {
    assert.throws(() => acceptConnectorHeartbeat(record, { ...heartbeat, publicUrl }, { allowTemporaryTunnel: true }));
  }
  const next = { ...heartbeat, publicUrl: "https://new-tunnel.trycloudflare.com" };
  assert.throws(() => acceptConnectorHeartbeat(record, next));
  assert.equal(acceptConnectorHeartbeat(record, next, { allowTemporaryTunnel: true }).publicUrl, next.publicUrl);
});
