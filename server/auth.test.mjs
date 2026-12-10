import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createAuthUser, createSessionManager, ensureAuthUsersStore, listAuthUsers, updateAuthUser } from "./auth.mjs";
import { createFiscalServer } from "./index.mjs";

test("Autenticação individual: hash scrypt sem senha em texto claro, RBAC e sessões independentes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-auth-"));
  try {
    await ensureAuthUsersStore(dir);
    const rawFile = await readFile(join(dir, "auth-users.json"), "utf8");
    assert.ok(!rawFile.includes("Wdtech@2026"), "Senha inicial nunca deve ser salva em texto claro");

    const mgr = createSessionManager();
    const adminSess = await mgr.login({ username: "admin", password: "Wdtech@2026", dataDir: dir });
    assert.equal(adminSess.role, "administrador");

    await assert.rejects(mgr.login({ username: "admin", password: "wrong", dataDir: dir }), /inválidos/);

    const created = await createAuthUser(
      { username: "maria.fiscal", displayName: "Maria Fiscal", password: "SenhaForte#1", role: "analista_fiscal" },
      dir,
    );
    assert.equal(created.role, "analista_fiscal");

    const mariaSess = await mgr.login({ username: "maria.fiscal", password: "SenhaForte#1", dataDir: dir });
    assert.notEqual(mariaSess.token, adminSess.token);
    assert.equal(mgr.activeCount(), 2);

    const users = await listAuthUsers(dir);
    const adminUser = users.find((u) => u.username === "admin");
    await assert.rejects(updateAuthUser(adminUser.id, { active: false }, dir), /único administrador ativo/);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => {});
  }
});

test("Acesso remoto/túnel HTTPS exige autenticação individual (401 sem cookie, 200 após login)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-remote-auth-"));
  const server = createFiscalServer({ dataDir: dir });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Simular requisição vinda do túnel Cloudflare (header cf-connecting-ip) sem cookie -> 401 obrigatório
    const unauth = await fetch(`${baseUrl}/api/config`, {
      headers: { "cf-connecting-ip": "203.0.113.10" },
    });
    assert.equal(unauth.status, 401);

    // Efetuar login individual via túnel
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.10", "x-forwarded-proto": "https" },
      body: JSON.stringify({ username: "admin", password: "Wdtech@2026" }),
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get("set-cookie") || "";
    assert.ok(setCookie.includes("wdtech_session="));
    assert.ok(setCookie.includes("HttpOnly"));
    assert.ok(setCookie.includes("Secure"));

    const cookiePair = setCookie.split(";")[0];
    const authed = await fetch(`${baseUrl}/api/config`, {
      headers: { "cf-connecting-ip": "203.0.113.10", cookie: cookiePair },
    });
    assert.equal(authed.status, 200);
  } finally {
    server.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => {});
  }
});
