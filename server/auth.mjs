import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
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

export async function ensureAuthUsersStore(dataDir = getDataDir()) {
  const filePath = join(dataDir, "auth-users.json");
  try {
    const parsed = JSON.parse(await readFile(filePath, "utf8"));
    if (Array.isArray(parsed.users) && parsed.users.length > 0) {
      return parsed;
    }
  } catch {
    // Primeiro provisionamento local
  }

  const now = new Date().toISOString();
  const initialStore = {
    schemaVersion: 1,
    users: [
      {
        id: randomUUID(),
        username: "admin",
        displayName: "Administrador WDTECH",
        role: "administrador",
        active: true,
        passwordHash: hashPassword("Wdtech@2026"),
        mustChangePassword: true,
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
  await atomicWriteJson(filePath, initialStore);
  return initialStore;
}

export async function listAuthUsers(dataDir = getDataDir()) {
  const store = await ensureAuthUsersStore(dataDir);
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
  if (String(password || "").length < 6) {
    throw new Error("A senha deve possuir no mínimo 6 caracteres.");
  }
  const store = await ensureAuthUsersStore(dataDir);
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
  const store = await ensureAuthUsersStore(dataDir);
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
    if (newPassword.length < 6) {
      throw new Error("A nova senha deve possuir no mínimo 6 caracteres.");
    }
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

export function createSessionManager() {
  const sessions = new Map();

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
    for (const [token, sess] of sessions) {
      if (sess.expiresAt <= now) sessions.delete(token);
    }
  }

  async function login({ username, password, dataDir = getDataDir() }) {
    pruneExpired();
    const uname = String(username || "").trim().toLowerCase();
    const store = await ensureAuthUsersStore(dataDir);
    const user = store.users.find((u) => u.username === uname);
    if (!user || !user.active || !verifyPassword(password, user.passwordHash)) {
      throw new Error("Usuário ou senha inválidos.");
    }
    const token = randomBytes(32).toString("hex");
    const session = {
      token,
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
    sessions.set(token, session);
    return session;
  }

  function getSessionFromRequest(req) {
    pruneExpired();
    const cookies = parseCookies(req);
    const token = cookies[SESSION_COOKIE];
    if (!token) return null;
    const sess = sessions.get(token);
    if (!sess) return null;
    if (sess.expiresAt <= Date.now()) {
      sessions.delete(token);
      return null;
    }
    return sess;
  }

  function logoutRequest(req) {
    const cookies = parseCookies(req);
    const token = cookies[SESSION_COOKIE];
    if (token) sessions.delete(token);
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
    getSessionFromRequest,
    logoutRequest,
    buildSetCookieHeader,
    activeCount: () => {
      pruneExpired();
      return sessions.size;
    },
  };
}
