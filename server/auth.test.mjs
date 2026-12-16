import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  bootstrapAdminUser,
  canAllowExternalAccess,
  changeOwnPassword,
  createAuthUser,
  createSessionManager,
  getAuthBootstrapStatus,
  listAuthUsers,
  updateAuthUser,
} from "./auth.mjs";
import { createFiscalServer } from "./index.mjs";

test("Provisionamento seguro sem senha fixa pública, hash scrypt, RBAC e sessões independentes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-auth-"));
  try {
    // Nova instalação: nenhum usuário pré-criado e acesso externo bloqueado até provisionamento
    const initialBoot = await getAuthBootstrapStatus(dir);
    assert.equal(initialBoot.needsBootstrap, true);
    const extBefore = await canAllowExternalAccess(dir);
    assert.equal(extBefore.allowed, false);

    // Senha fraca é rejeitada
    await assert.rejects(
      bootstrapAdminUser({ username: "admin", displayName: "Admin", password: "123" }, dir),
      /mínimo 8 caracteres/,
    );

    // Provisionamento seguro cria administrador com mustChangePassword=false e sem senha em texto claro
    const admin = await bootstrapAdminUser(
      { username: "admin", displayName: "Administrador WDTECH", password: "AdminSecure#2026" },
      dir,
    );
    assert.equal(admin.role, "administrador");
    assert.equal(admin.mustChangePassword, false);

    const rawFile = await readFile(join(dir, "auth-users.json"), "utf8");
    assert.ok(!rawFile.includes("AdminSecure#2026"), "Senha nunca deve ser salva em texto claro");

    // Segundo bootstrap é bloqueado
    await assert.rejects(
      bootstrapAdminUser({ username: "admin2", displayName: "Outro", password: "OutroSecure#2026" }, dir),
      /já foi concluído/,
    );

    const mgr = createSessionManager({ dataDir: dir });
    const adminSess = await mgr.login({ username: "admin", password: "AdminSecure#2026", dataDir: dir });
    assert.equal(adminSess.role, "administrador");
    await assert.rejects(mgr.login({ username: "admin", password: "wrong", dataDir: dir }), /inválidos/);

    // Sessão persistida com hash SHA-256 sobrevive ao reinício do servidor sem gravar token puro
    await new Promise((r) => setTimeout(r, 40));
    const sessionsFileRaw = await readFile(join(dir, "auth-sessions.json"), "utf8");
    assert.ok(!sessionsFileRaw.includes(adminSess.token), "Token puro não deve ser gravado em disco");
    const mgrAfterRestart = createSessionManager({ dataDir: dir });
    const restored = mgrAfterRestart.getSessionFromRequest({ headers: { cookie: `wdtech_session=${adminSess.token}` } });
    assert.equal(restored?.username, "admin");

    // Criação de usuário individual com perfil Analista Fiscal
    const created = await createAuthUser(
      { username: "maria.fiscal", displayName: "Maria Fiscal", password: "MariaSecure#2026", role: "analista_fiscal" },
      dir,
    );
    assert.equal(created.role, "analista_fiscal");

    const mariaSess = await mgr.login({ username: "maria.fiscal", password: "MariaSecure#2026", dataDir: dir });
    assert.notEqual(mariaSess.token, adminSess.token);
    assert.equal(mgr.activeCount(), 2);

    const users = await listAuthUsers(dir);
    const adminUser = users.find((u) => u.username === "admin");
    await assert.rejects(updateAuthUser(adminUser.id, { active: false }, dir), /único administrador ativo/);

    // Troca da própria senha exige senha diferente da atual
    await assert.rejects(
      changeOwnPassword({ userId: admin.id, currentPassword: "AdminSecure#2026", newPassword: "AdminSecure#2026" }, dir),
      /diferente da senha atual/,
    );
    const changed = await changeOwnPassword(
      { userId: admin.id, currentPassword: "AdminSecure#2026", newPassword: "AdminNova#2027" },
      dir,
    );
    assert.equal(changed.mustChangePassword, false);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => {});
  }
});

test("Bloqueio de acesso externo enquanto senha padrão estiver ativa, troca obrigatória e RBAC remoto", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wdtech-remote-auth-"));
  const server = createFiscalServer({ dataDir: dir });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Antes do bootstrap: acesso externo bloqueado (403)
    const extBlockedBoot = await fetch(`${baseUrl}/api/config`, {
      headers: { "cf-connecting-ip": "203.0.113.10" },
    });
    assert.equal(extBlockedBoot.status, 403);

    // 2. Provisionar admin localmente (127.0.0.1) via POST /api/auth/bootstrap
    const bootRes = await fetch(`${baseUrl}/api/auth/bootstrap`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", displayName: "Admin", password: "InitSecure#2026" }),
    });
    assert.equal(bootRes.status, 201);

    // Simular estado legado de senha padrão ativa (mustChangePassword=true)
    const usersPath = join(dir, "auth-users.json");
    const store = JSON.parse(await readFile(usersPath, "utf8"));
    store.users[0].mustChangePassword = true;
    await writeFile(usersPath, JSON.stringify(store, null, 2), "utf8");

    // Enquanto senha padrão estiver ativa, túnel externo e acesso externo são BLOQUEADOS (403)
    const extBlockedDefault = await fetch(`${baseUrl}/api/config`, {
      headers: { "cf-connecting-ip": "203.0.113.10" },
    });
    assert.equal(extBlockedDefault.status, 403);
    const tunnelBlocked = await fetch(`${baseUrl}/api/remote-access/tunnel/start`, { method: "POST" });
    assert.equal(tunnelBlocked.status, 403);

    // Login local com senha padrão exige troca obrigatória antes de acessar /api/config
    const loginLocal = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "admin", password: "InitSecure#2026" }),
    });
    assert.equal(loginLocal.status, 200);
    const cookieLocal = (loginLocal.headers.get("set-cookie") || "").split(";")[0];

    const blockedUntilChange = await fetch(`${baseUrl}/api/config`, { headers: { cookie: cookieLocal } });
    assert.equal(blockedUntilChange.status, 403);

    // Trocar a senha padrão via /api/auth/change-password desbloqueia tudo!
    const changeRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: cookieLocal },
      body: JSON.stringify({ currentPassword: "InitSecure#2026", newPassword: "AdminStrong#2027" }),
    });
    assert.equal(changeRes.status, 200);

    // Acesso remoto sem cookie -> 401; após login via túnel -> 200 com cookie HttpOnly + Secure
    const unauthRemote = await fetch(`${baseUrl}/api/config`, {
      headers: { "cf-connecting-ip": "203.0.113.10" },
    });
    assert.equal(unauthRemote.status, 401);

    const loginRemote = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.10", "x-forwarded-proto": "https" },
      body: JSON.stringify({ username: "admin", password: "AdminStrong#2027" }),
    });
    assert.equal(loginRemote.status, 200);
    const setCookie = loginRemote.headers.get("set-cookie") || "";
    assert.ok(setCookie.includes("HttpOnly"));
    assert.ok(setCookie.includes("Secure"));

    const cookieRemote = setCookie.split(";")[0];
    const authedRemote = await fetch(`${baseUrl}/api/config`, {
      headers: { "cf-connecting-ip": "203.0.113.10", cookie: cookieRemote },
    });
    assert.equal(authedRemote.status, 200);

    // Criar usuário Auditor e confirmar bloqueio RBAC (403) ao tentar listar usuários
    const createAuditor = await fetch(`${baseUrl}/api/auth/users`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: cookieRemote },
      body: JSON.stringify({ username: "auditor1", displayName: "Auditor Externo", password: "AuditSecure#2026", role: "auditor" }),
    });
    assert.equal(createAuditor.status, 201);

    const loginAuditor = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.10" },
      body: JSON.stringify({ username: "auditor1", password: "AuditSecure#2026" }),
    });
    const cookieAuditor = (loginAuditor.headers.get("set-cookie") || "").split(";")[0];
    const forbiddenUsers = await fetch(`${baseUrl}/api/auth/users`, {
      headers: { "cf-connecting-ip": "203.0.113.10", cookie: cookieAuditor },
    });
    assert.equal(forbiddenUsers.status, 403);
    // O perfil autenticado nunca pode herdar o administrador legado do arquivo session.json.
    const auditorHeaders = { "cf-connecting-ip": "203.0.113.10", cookie: cookieAuditor, "content-type": "application/json" };
    const auditSession = await fetch(`${baseUrl}/api/session`, { headers: auditorHeaders });
    assert.equal(auditSession.status, 200);
    const sessionView = await auditSession.json();
    assert.equal(sessionView.role, "auditor");
    assert.equal(sessionView.permissions.executeUpdate, false);
    assert.equal(Object.hasOwn(sessionView, "token"), false);
    for (const path of ["/api/session", "/api/config/save", "/api/ansg/test", "/api/write-policy/enable",
      "/api/write-policy/disable", "/api/write-policy/verify-backup", "/api/proposals/11111111-1111-4111-8111-111111111111/approve",
      "/api/proposals/11111111-1111-4111-8111-111111111111/reject", "/api/proposals/11111111-1111-4111-8111-111111111111/apply",
      "/api/revert/11111111-1111-4111-8111-111111111111/apply"]) {
      const forbidden = await fetch(baseUrl + path, {
        method: "POST", headers: auditorHeaders, body: JSON.stringify({ role: "administrador" }),
      });
      assert.equal(forbidden.status, 403, path);
    }
    const localAnonymous = await fetch(baseUrl + "/api/config");
    assert.equal(localAnonymous.status, 401);

    // Ao desativar autenticação local (requireAuth=false), o localhost acessa sem 401,
    // mas o acesso remoto (túnel/LAN) continua estritamente exigindo login (401).
    const disableLocalAuth = await fetch(`${baseUrl}/api/remote-access/config`, {
      method: "POST",
      headers: { cookie: cookieRemote, "content-type": "application/json" },
      body: JSON.stringify({ requireAuth: false }),
    });
    assert.equal(disableLocalAuth.status, 200);
    const localWithAuthDisabled = await fetch(baseUrl + "/api/config");
    assert.equal(localWithAuthDisabled.status, 200);
    const remoteStillRequiresAuth = await fetch(baseUrl + "/api/config", {
      headers: { "cf-connecting-ip": "203.0.113.10" },
    });
    assert.equal(remoteStillRequiresAuth.status, 401);
    // Sem conexão real, a simulação não pode fabricar o estado atual do produto.
    const noDatabase = await fetch(baseUrl + "/api/proposals/11111111-1111-4111-8111-111111111111/simulate", {
      method: "POST", headers: { cookie: cookieRemote, "content-type": "application/json" }, body: "{}",
    });
    assert.equal(noDatabase.status, 400);
    assert.match((await noDatabase.json()).error, /ANSG real/);

  } finally {
    server.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => {});
  }
});
