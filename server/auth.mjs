import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { getDataDir, ROLE_PERMISSIONS } from "./store.mjs";

const SESSION_COOKIE = "wdtech_session";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 horas
const VALID_ROLES = Object.keys(ROLE_PERMISSIONS);

function hashPassword(password, saltHex = randomBytes(16).toString("hex")) {
  const derived = scryptSync(String(password), saltHex, 64).toString("hex");
  return `${saltHex}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const parts = String(storedHash || "").split(":");
  if (parts.length !== 2) return false;
  const [saltHex, expectedHex] = parts;
  const actualBuf = scryptSync(String(password), saltHex, 64);
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}

export function validateStrongPassword(password) {
  const pw = String(password || "");
  if (pw.length < 8) {
    throw new Error("A senha deve possuir no mínimo 8 caracteres.");
  }
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) {
    throw new Error("A senha deve conter pelo menos uma letra e um número.");
  }
  return pw;
}

async function atomicWriteJson(filePath, data) {
  await mkdir(join(filePath, ".."), { recursive: true, mode: 0o700 });
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(data, null, 2), { flag: "wx", mode: 0o600, encoding: "utf8" });
    await rename(tmp, filePath);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}

export function normalizeRole(role) {
  const r = String(role || "").trim().toLowerCase();
  return VALID_ROLES.includes(r) ? r : "analista_fiscal";
}

export async function loadAuthUsersStore(dataDir = getDataDir()) {
  const filePath = join(dataDir, "auth-users.json");
  try {
    const parsed = JSON.parse(await readFile(filePath, "utf8"));
    if (Array.isArray(parsed.users)) {
      return parsed;
    }
  } catch {
    // Ainda não existe: nova instalação aguarda provisionamento seguro do administrador (sem senha fixa pública)
  }
  return { schemaVersion: 1, users: [] };
}

export async function getAuthBootstrapStatus(dataDir = getDataDir()) {
  const store = await loadAuthUsersStore(dataDir);
  const activeAdmins = store.users.filter((u) => u.active && u.role === "administrador");
  const needsBootstrap = activeAdmins.length === 0;
  const hasPendingPasswordChange = activeAdmins.some((u) => Boolean(u.mustChangePassword));
  return {
    needsBootstrap,
    hasPendingPasswordChange,
    totalUsers: store.users.length,
  };
}

export async function canAllowExternalAccess(dataDir = getDataDir()) {
  const st = await getAuthBootstrapStatus(dataDir);
  if (st.needsBootstrap) {
    return {
      allowed: false,
      reason: "Conclua o provisionamento do Administrador no servidor local (127.0.0.1) antes de habilitar o acesso externo.",
    };
  }
  if (st.hasPendingPasswordChange) {
    return {
      allowed: false,
      reason: "Acesso externo bloqueado enquanto a senha padrão do Administrador estiver ativa. Altere a senha primeiro.",
    };
  }
  return { allowed: true, reason: null };
}

export async function bootstrapAdminUser({ username, displayName, password }, dataDir = getDataDir()) {
  const store = await loadAuthUsersStore(dataDir);
  if (store.users.some((u) => u.active && u.role === "administrador")) {
    throw new Error("O provisionamento inicial do Administrador já foi concluído.");
  }
  const uname = String(username || "admin").trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(uname)) {
    throw new Error("Nome de usuário inválido (use 3 a 32 caracteres: letras, números, ponto, traço ou sublinhado).");
  }
  validateStrongPassword(password);
  const now = new Date().toISOString();
  const adminUser = {
    id: randomUUID(),
    username: uname,
    displayName: String(displayName || "Administrador WDTECH").trim().slice(0, 80),
    role: "administrador",
    active: true,
    passwordHash: hashPassword(password),
    mustChangePassword: false,
    createdAt: now,
    updatedAt: now,
  };
  store.users.push(adminUser);
  await atomicWriteJson(join(dataDir, "auth-users.json"), store);
  return {
    id: adminUser.id,
    username: adminUser.username,
    displayName: adminUser.displayName,
    role: adminUser.role,
    roleLabel: ROLE_PERMISSIONS[adminUser.role].label,
    active: true,
    mustChangePassword: false,
  };
}

export async function listAuthUsers(dataDir = getDataDir()) {
  const store = await loadAuthUsersStore(dataDir);
  return store.users.map((u) => ({
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    role: u.role,
    roleLabel: ROLE_PERMISSIONS[u.role]?.label || u.role,
    active: Boolean(u.active),
    mustChangePassword: Boolean(u.mustChangePassword),
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  }));
}

export async function createAuthUser({ username, displayName, password, role }, dataDir = getDataDir()) {
  const uname = String(username || "").trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(uname)) {
    throw new Error("Nome de usuário inválido (use 3 a 32 caracteres: letras, números, ponto, traço ou sublinhado).");
  }
  validateStrongPassword(password);
  const store = await loadAuthUsersStore(dataDir);
  if (store.users.some((u) => u.username === uname)) {
    throw new Error(`Já existe um usuário cadastrado com o login "${uname}".`);
  }
  const now = new Date().toISOString();
  const normRole = normalizeRole(role);
  const newUser = {
    id: randomUUID(),
    username: uname,
    displayName: String(displayName || uname).trim().slice(0, 80),
    role: normRole,
    active: true,
    passwordHash: hashPassword(password),
    mustChangePassword: false,
    createdAt: now,
    updatedAt: now,
  };
  store.users.push(newUser);
  await atomicWriteJson(join(dataDir, "auth-users.json"), store);
  return {
    id: newUser.id,
    username: newUser.username,
    displayName: newUser.displayName,
    role: newUser.role,
    roleLabel: ROLE_PERMISSIONS[newUser.role]?.label || newUser.role,
    active: true,
  };
}

export async function updateAuthUser(userId, { displayName, role, active, newPassword }, dataDir = getDataDir()) {
  const store = await loadAuthUsersStore(dataDir);
  const target = store.users.find((u) => u.id === userId);
  if (!target) throw new Error("Usuário não encontrado.");

  if (active === false) {
    const otherActiveAdmins = store.users.filter((u) => u.id !== userId && u.active && u.role === "administrador");
    if (target.role === "administrador" && otherActiveAdmins.length === 0) {
      throw new Error("Não é permitido desativar o único administrador ativo do sistema.");
    }
  }

  if (typeof displayName === "string" && displayName.trim()) {
    target.displayName = displayName.trim().slice(0, 80);
  }
  if (role !== undefined) {
    const nextRole = normalizeRole(role);
    if (target.role === "administrador" && nextRole !== "administrador") {
      const otherActiveAdmins = store.users.filter((u) => u.id !== userId && u.active && u.role === "administrador");
      if (otherActiveAdmins.length === 0) {
        throw new Error("Mantenha ao menos um administrador ativo.");
      }
    }
    target.role = nextRole;
  }
  if (typeof active === "boolean") {
    target.active = active;
  }
  if (typeof newPassword === "string" && newPassword.length > 0) {
    validateStrongPassword(newPassword);
    target.passwordHash = hashPassword(newPassword);
    target.mustChangePassword = false;
  }
  target.updatedAt = new Date().toISOString();
  await atomicWriteJson(join(dataDir, "auth-users.json"), store);
  return {
    id: target.id,
    username: target.username,
    displayName: target.displayName,
    role: target.role,
    roleLabel: ROLE_PERMISSIONS[target.role]?.label || target.role,
    active: target.active,
    mustChangePassword: Boolean(target.mustChangePassword),
  };
}

export async function changeOwnPassword({ userId, currentPassword, newPassword }, dataDir = getDataDir()) {
  const store = await loadAuthUsersStore(dataDir);
  const target = store.users.find((u) => u.id === userId);
  if (!target || !target.active) throw new Error("Usuário não encontrado ou inativo.");
  if (!verifyPassword(currentPassword, target.passwordHash)) {
    throw new Error("Senha atual incorreta.");
  }
  if (String(currentPassword) === String(newPassword)) {
    throw new Error("A nova senha deve ser diferente da senha atual.");
  }
  validateStrongPassword(newPassword);
  target.passwordHash = hashPassword(newPassword);
  target.mustChangePassword = false;
  target.updatedAt = new Date().toISOString();
  await atomicWriteJson(join(dataDir, "auth-users.json"), store);
  return {
    id: target.id,
    username: target.username,
    displayName: target.displayName,
    role: target.role,
    roleLabel: ROLE_PERMISSIONS[target.role]?.label || target.role,
    mustChangePassword: false,
  };
}

function hashSessionToken(token) {
  return createHash("sha256").update(String(token || "")).digest("hex");
}

export function createSessionManager({ dataDir = null } = {}) {
  const sessions = new Map();
  const sessionsFile = dataDir ? join(dataDir, "auth-sessions.json") : null;

  if (sessionsFile) {
    try {
      const parsed = JSON.parse(readFileSync(sessionsFile, "utf8"));
      const now = Date.now();
      for (const item of Array.isArray(parsed?.sessions) ? parsed.sessions : []) {
        if (item && typeof item.tokenHash === "string" && Number(item.expiresAt) > now && ROLE_PERMISSIONS[item.role]) {
          sessions.set(item.tokenHash, {
            tokenHash: item.tokenHash,
            userId: item.userId,
            username: item.username,
            operatorName: item.operatorName,
            role: item.role,
            roleLabel: ROLE_PERMISSIONS[item.role]?.label || item.role,
            permissions: { ...ROLE_PERMISSIONS[item.role] },
            mustChangePassword: Boolean(item.mustChangePassword),
            createdAt: item.createdAt,
            expiresAt: Number(item.expiresAt),
          });
        }
      }
    } catch {
      // Ainda sem sessões persistidas
    }
  }

  function persistSessions() {
    if (!sessionsFile) return;
    const now = Date.now();
    const list = [];
    for (const [tokenHash, sess] of sessions) {
      if (sess.expiresAt > now) {
        list.push({
          tokenHash,
          userId: sess.userId,
          username: sess.username,
          operatorName: sess.operatorName,
          role: sess.role,
          mustChangePassword: Boolean(sess.mustChangePassword),
          createdAt: sess.createdAt,
          expiresAt: sess.expiresAt,
        });
      }
    }
    void atomicWriteJson(sessionsFile, { schemaVersion: 1, sessions: list }).catch(() => {});
  }

  function parseCookies(req) {
    const raw = String(req.headers.cookie || "");
    const out = {};
    for (const part of raw.split(";")) {
      const idx = part.indexOf("=");
      if (idx <= 0) continue;
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k) out[k] = decodeURIComponent(v);
    }
    return out;
  }

  function pruneExpired() {
    const now = Date.now();
    let changed = false;
    for (const [tokenHash, sess] of sessions) {
      if (sess.expiresAt <= now) {
        sessions.delete(tokenHash);
        changed = true;
      }
    }
    if (changed) persistSessions();
  }

  function issueSessionForUser(user) {
    pruneExpired();
    const token = randomBytes(32).toString("hex");
    const tokenHash = hashSessionToken(token);
    const session = {
      token,
      tokenHash,
      userId: user.id,
      username: user.username,
      operatorName: user.displayName,
      role: user.role,
      roleLabel: ROLE_PERMISSIONS[user.role]?.label || user.role,
      permissions: { ...ROLE_PERMISSIONS[user.role] },
      mustChangePassword: Boolean(user.mustChangePassword),
      createdAt: new Date().toISOString(),
      expiresAt: Date.now() + SESSION_TTL_MS,
    };
    sessions.set(tokenHash, session);
    persistSessions();
    return session;
  }

  async function login({ username, password, dataDir: loginDataDir = dataDir || getDataDir() }) {
    pruneExpired();
    const uname = String(username || "").trim().toLowerCase();
    const store = await loadAuthUsersStore(loginDataDir);
    const user = store.users.find((u) => u.username === uname);
    if (!user || !user.active || !verifyPassword(password, user.passwordHash)) {
      throw new Error("Usuário ou senha inválidos.");
    }
    return issueSessionForUser(user);
  }

  function getSessionFromRequest(req) {
    pruneExpired();
    const cookies = parseCookies(req);
    const token = cookies[SESSION_COOKIE];
    if (!token) return null;
    const tokenHash = hashSessionToken(token);
    const sess = sessions.get(tokenHash);
    if (!sess) return null;
    if (sess.expiresAt <= Date.now()) {
      sessions.delete(tokenHash);
      persistSessions();
      return null;
    }
    return sess;
  }

  function markPasswordChanged(userId) {
    let changed = false;
    for (const sess of sessions.values()) {
      if (sess.userId === userId) {
        sess.mustChangePassword = false;
        changed = true;
      }
    }
    if (changed) persistSessions();
  }

  function logoutRequest(req) {
    const cookies = parseCookies(req);
    const token = cookies[SESSION_COOKIE];
    if (token) {
      sessions.delete(hashSessionToken(token));
      persistSessions();
    }
  }

  function buildSetCookieHeader(token, req, { clear = false } = {}) {
    const isHttps =
      req.headers["x-forwarded-proto"] === "https" ||
      Boolean(req.socket?.encrypted);
    const parts = [
      `${SESSION_COOKIE}=${clear ? "" : encodeURIComponent(token)}`,
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      clear ? "Max-Age=0" : `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    ];
    if (isHttps) parts.push("Secure");
    return parts.join("; ");
  }

  return {
    login,
    issueSessionForUser,
    getSessionFromRequest,
    markPasswordChanged,
    logoutRequest,
    buildSetCookieHeader,
    activeCount: () => {
      pruneExpired();
      return sessions.size;
    },
  };
}
