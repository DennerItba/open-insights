import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  ensureConnectorIdentity,
  isAllowedCorsOrigin,
  rotateConnectorToken,
  verifyConnectorToken,
} from "./connector-identity.mjs";
import { createFiscalServer } from "./index.mjs";

test("Instalação nova (virgem) não possui vínculo com DAMI EMBALAGENS, credenciais ou empresa predefinida", async () => {
  const dirA = await mkdtemp(join(tmpdir(), "wdtech-fresh-a-"));
  const dirB = await mkdtemp(join(tmpdir(), "wdtech-fresh-b-"));
  const server = createFiscalServer({ dataDir: dirA });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Verificar /api/health em instalação limpa
    const health = await (await fetch(`${baseUrl}/api/health`)).json();
    assert.equal(health.configured, false);
    assert.equal(health.connected, false);
    assert.equal(health.companyRazaoSocial, "");
    assert.equal(health.companyCnpj, "");
    assert.equal(health.ansgWriteEnabled, false);
    assert.ok(health.installationId && health.installationId.length >= 30);

    const healthJson = JSON.stringify(health);
    assert.ok(!/DAMI/i.test(healthJson), "Instalação limpa nunca deve referenciar DAMI");
    assert.ok(!healthJson.includes("13434511000163"), "Instalação limpa nunca deve conter CNPJ da base de testes");

    // 2. Verificar /api/auth/me exige provisionamento seguro (sem senha fixa pública)
    const authMe = await (await fetch(`${baseUrl}/api/auth/me`)).json();
    assert.equal(authMe.needsBootstrap, true);
    assert.equal(authMe.authenticated, false);
    assert.equal(authMe.externalAccessAllowed, false);

    // 3. Verificar /api/write-policy inicia bloqueado e sem fingerprint fixo
    const wp = await (await fetch(`${baseUrl}/api/write-policy`)).json();
    assert.equal(wp.effectiveWriteEnabled, false);
    assert.equal(wp.policy.authorizedFingerprint, "");
    assert.equal(wp.policy.authorizedClusterId, "");

    // 4. Isolamento multiservidor: duas instalações distintas recebem installationId e tokens exclusivos
    const idA = await ensureConnectorIdentity(dirA);
    const idB = await ensureConnectorIdentity(dirB);
    assert.notEqual(idA.installationId, idB.installationId);
    assert.notEqual(idA.connectorTokenHash, idB.connectorTokenHash);

    // 5. Rotação e verificação de token do conector + CORS Vercel
    const rotated = await rotateConnectorToken(dirA);
    assert.equal(await verifyConnectorToken(rotated.connectorToken, dirA), true);
    assert.equal(await verifyConnectorToken("token-invalido-000000", dirA), false);
    assert.equal(isAllowedCorsOrigin("https://wdtech-fiscal.vercel.app"), true);
    assert.equal(isAllowedCorsOrigin("https://site-desconhecido.example.com"), false);
    assert.equal(isAllowedCorsOrigin("https://wdtechfiscal-five.vercel.app"), true);
    assert.equal(isAllowedCorsOrigin("https://projeto-terceiro.vercel.app"), false);
    assert.equal(isAllowedCorsOrigin("https://wdtechfiscal-five.vercel.app.evil.example"), false);
    assert.equal(isAllowedCorsOrigin("https://portal-cliente.example.com", ["https://portal-cliente.example.com"]), true);

    // Preflight CORS vindo do Vercel deve retornar 204 com cabeçalhos seguros
    const preflight = await fetch(`${baseUrl}/api/health`, {
      method: "OPTIONS",
      headers: { origin: "https://wdtech-fiscal.vercel.app" },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), "https://wdtech-fiscal.vercel.app");
  } finally {
    server.close();
    await rm(dirA, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => {});
    await rm(dirB, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => {});
  }
});
