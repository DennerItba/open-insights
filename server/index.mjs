import { execSync, spawn } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import http from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

import {
  getAnsgCestByNcm,
  getAnsgDashboard,
  getAnsgProductDetail,
  getAnsgSelectedCompany,
  scanAnsgActiveProductsForAudit,
  searchAnsgCest,
  searchAnsgIbsCbs,
  searchAnsgProducts,
  testAnsgConnection,
} from "./ansg.mjs";
import { inspectAnsgFiscalCatalog } from "./ansg-catalog.mjs";
import { inspectAnsgCompatibility } from "./ansg-compatibility.mjs";
import { createAnsgTransactionalExecutor, getAnsgDatabaseIdentity } from "./ansg-writer.mjs";
import { generateNereusConfigTrib, getNereusConfigTribJob, listNereusConfigTrib, resolveCompanyRegimePolicy, startNereusConfigTribJob } from "./nereus-config-trib.mjs";
import {
  ensureConnectorIdentity,
  getPublicConnectorIdentity,
  isAllowedCorsOrigin,
  rotateConnectorToken,
  updateConnectorSettings,
  verifyConnectorToken,
} from "./connector-identity.mjs";
import {
  cancelMassAuditJob,
  exportMassAuditCsv,
  exportMassAuditJson,
  getActiveMassAuditJob,
  getMassAuditJobView,
  loadPersistedCompanyAudit,
  startMassAuditJob,
} from "./audit-jobs.mjs";
import { getCentralTablesSummary, syncIbgeMunicipios } from "./central-catalog.mjs";
import { CONFAZ_CEST_SEGMENTS, importLocalCestCatalog, loadLocalCestCatalog, matchCestForNcm } from "./cest.mjs";
import { getCompanyFiscalContext, confirmCompanyFiscalRegime, loadSavedCompanyProfile, searchCnaeCatalog, syncCompanyFiscalProfile } from "./company-profile.mjs";
import {
  auditDfeXmlAgainstRules,
  calculateNt2026008Values,
  inspectAnsgDfeRules,
  listRecentAnsgXmls,
  readAnsgXmlById,
} from "./dfe-rules.mjs";
import { hasProtectedPassword, loadProtectedPassword, saveProtectedPassword } from "./dpapi.mjs";
import { listBackups } from "./backup.mjs";
import { runSystemDiagnostics } from "./diagnostics.mjs";
import { applyApprovedProposal, isErpWriteEnabled, revertExecution } from "./erp-writer.mjs";
import { cancelImpactJob, getImpactJob, startImpactAnalysisJob } from "./impact-engine.mjs";
import { analyzeProductWithMit } from "./mit.mjs";
import { createOfficialRtcClient } from "./official-rtc.mjs";
import { createAppUpdateChecker, getInAppUpdateStatus, startInAppUpdate } from "./app-updates.mjs";
import { approveProposal, createProposal, listProposals, rejectProposal } from "./proposals.mjs";
import {
  auditProductsWithLocalNcm,
  diffNcmVersions,
  getNcmHierarchy,
  getNcmStatus,
  listNcmVersions,
  loadLocalNcm,
  searchLocalNcm,
  syncOfficialNcm,
} from "./ncm.mjs";
import { loadApprovedNcmRules, normalizeNcmPreflightPolicy, requiresNcmPreflight, validateNcmPreflight } from "./ncm-preflight.mjs";
import {
  cancelNcmJob,
  exportNcmCorrectionCsv,
  getNcmAnalysisJobView,
  getNcmApplyJobView,
  loadLatestNcmAnalysis,
  researchSingleProductNcm,
  startNcmAnalysisJob,
  startNcmApplyJob,
} from "./ncm-correction-jobs.mjs";
import { extractNormativeMetadata, saveProcessedDocument, searchDigitalLibrary } from "./normative-processor.mjs";
import { listNotifications, markNotificationRead } from "./notifications.mjs";
import {
  COMMERCIAL_SEGMENTS,
  COMPANY_REGIMES,
  evaluateReformaAudit,
  LEGAL_BASE,
  TAX_TREATMENTS,
  TRANSITION_SCHEDULE,
} from "./reforma-tributaria.mjs";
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
import {
  checkWindowsAutoStart,
  configureWindowsAutoStart,
  createTunnelManager,
  findCloudflaredBinary,
  getLocalNetworkUrls,
  loadRemoteAccessConfig,
  saveRemoteAccessConfig,
} from "./remote-access.mjs";
import { buildReportMeta, generateCsvReport, generateExcelXmlReport, generatePrintableHtmlReport } from "./reports.mjs";
import { getRtcCatalogStatus, importRtcCatalog, listRtcVersions, loadLocalRtcCatalog, syncOfficialRtcFromRfb } from "./rtc-catalog.mjs";
import { simulateReformaTax } from "./simulator.mjs";
import { getOfficialSourcesStatus } from "./sources.mjs";
import { appendAuditLog, getDataDir, loadConfig, loadSession, readAuditLogs, ROLE_PERMISSIONS, saveConfig, saveSession } from "./store.mjs";
import {
  cancelUpdateRun,
  getUpdateRun,
  loadUpdateConfig,
  saveUpdateConfig,
  startBackgroundScheduler,
  startUpdateRun,
} from "./update-engine.mjs";
import {
  applyDivergenciasFix,
  applyEanSanitization,
  getCentralAvisos,
  getSaneamentoAuditoria,
  revertAvisoVersion,
  updateAvisoStatus,
} from "./central-avisos-saneamento.mjs";
import {
  disableWritePolicy,
  enableWritePolicy,
  findLatestPgBackup,
  loadWritePolicy,
  verifyOrCreatePgBackup,
} from "./write-policy.mjs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const projectRoot = join(__dirname, "..");
const distDir = join(projectRoot, "dist");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
};

function getGitCommit() {
  try {
    return execSync("git rev-parse --short HEAD", { cwd: projectRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "local";
  }
}

async function getAppVersion() {
  try {
    const pkg = JSON.parse(await readFile(join(projectRoot, "package.json"), "utf8"));
    return pkg.version || "1.0.0";
  } catch {
    return "1.0.0";
  }
}

function sendJson(res, status, data) {
  if (res.writableEnded) return;
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store, no-cache, must-revalidate",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req, maxBytes = 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error("Corpo da requisição excede o limite permitido.");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function isDirectLocalhost(req) {
  const remote = req.socket.remoteAddress || "";
  const isLoopback = remote === "127.0.0.1" || remote === "::1" || remote === "::ffff:127.0.0.1";
  const isProxied = Boolean(req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"]);
  return isLoopback && !isProxied;
}

function isPrivateLanIp(req) {
  const remote = String(req.socket.remoteAddress || "").replace(/^::ffff:/, "");
  return (
    remote === "127.0.0.1" ||
    remote === "::1" ||
    remote.startsWith("10.") ||
    remote.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(remote)
  );
}

async function resolveSavedAnsgParams(dataDir) {
  const config = await loadConfig(dataDir);
  const password = await loadProtectedPassword(dataDir);
  if (password === null) {
    throw new Error("Credencial PostgreSQL ainda não salva. Configure e salve a conexão em Configurações.");
  }
  return {
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.user,
    password,
    sslMode: config.sslMode,
    companyId: config.companyId,
    companyName: config.companyName,
  };
}

async function getNcmIndex(dataDir) {
  try {
    const { catalog } = await loadLocalNcm(dataDir);
    return new Map(catalog.entries.map((entry) => [entry.code, entry]));
  } catch {
    return null;
  }
}

async function resolveEffectiveWriteState(dataDir, sess) {
  const policy = await loadWritePolicy(dataDir);
  const latestBackup = await findLatestPgBackup(dataDir);
  let liveIdentity = null;
  try {
    const params = await resolveSavedAnsgParams(dataDir);
    liveIdentity = await getAnsgDatabaseIdentity(params);
  } catch {
    // ANSG pode estar desconectado
  }

  const identityMatches = Boolean(
    liveIdentity &&
      policy.authorizedFingerprint &&
      liveIdentity.fingerprint === policy.authorizedFingerprint &&
      Boolean(policy.authorizedClusterId) &&
      liveIdentity.clusterId === policy.authorizedClusterId,
  );
  const backupValid = Boolean(latestBackup && latestBackup.sizeMB > 0);
  const policyEnabled = isErpWriteEnabled() || Boolean(policy.enabled);
  const effectiveWriteEnabled = Boolean(policyEnabled && identityMatches && backupValid);
  const canCurrentUserExecute = Boolean(effectiveWriteEnabled && sess.permissions?.executeUpdate);

  const blockReasons = [];
  if (!policyEnabled) {
    blockReasons.push("Gravação fiscal desabilitada nas Configurações.");
  }
  if (!liveIdentity) {
    blockReasons.push("Conexão com o banco ANSG não confirmada.");
  } else if (!identityMatches) {
    blockReasons.push("Identidade do banco ou Cluster ID PostgreSQL não corresponde à base autorizada.");
  }
  if (!backupValid) {
    blockReasons.push("Backup PostgreSQL verificável não localizado.");
  }
  if (!sess.permissions?.executeUpdate) {
    blockReasons.push(`Perfil atual (${sess.roleLabel || sess.role}) não possui permissão para aplicar alterações.`);
  }

  return {
    policy,
    liveIdentity,
    latestBackup,
    identityMatches,
    backupValid,
    effectiveWriteEnabled,
    canCurrentUserExecute,
    blockReasons,
  };
}

export function createFiscalServer({ dataDir = getDataDir(), staticDir = distDir, port = Number(process.env.WDTECH_FISCAL_PORT) || 3170, appUpdateChecker = createAppUpdateChecker() } = {}) {
  const commit = getGitCommit();
  let healthAnsgCache = { checkedAt: 0, connected: false, companyRazaoSocial: "", companyCnpj: "" };
  const sessionManager = createSessionManager({ dataDir });
  const officialRtc = createOfficialRtcClient();
  const tunnelManager = createTunnelManager({ port, dataDir });

  async function resolveRequestSession(req) {
    const authSess = sessionManager.getSessionFromRequest(req);
    if (authSess) return authSess;
    return loadSession(dataDir);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
    const pathname = url.pathname;
    const method = (req.method || "GET").toUpperCase();
    const directLocal = isDirectLocalhost(req);
    const viaTunnel = Boolean(req.headers["cf-connecting-ip"] || req.headers["x-forwarded-for"]);
    const remoteCfg = await loadRemoteAccessConfig(dataDir);
    const connectorIdentity = await ensureConnectorIdentity(dataDir);

    // Suporte a CORS seguro para frontend centralizado no Vercel ou origens autorizadas
    const origin = req.headers.origin;
    if (origin && isAllowedCorsOrigin(origin, connectorIdentity.allowedOrigins)) {
      res.setHeader("access-control-allow-origin", origin);
      res.setHeader("vary", "Origin");
      res.setHeader("access-control-allow-credentials", "true");
      res.setHeader("access-control-allow-headers", "content-type, x-wdtech-connector-token");
      res.setHeader("access-control-allow-methods", "GET, POST, PATCH, OPTIONS");
      if (method === "OPTIONS") {
        res.writeHead(204);
        return res.end();
      }
    }

    const presentedConnectorToken = String(req.headers["x-wdtech-connector-token"] || "");
    const hasValidConnectorToken = presentedConnectorToken
      ? await verifyConnectorToken(presentedConnectorToken, dataDir)
      : false;

    if (!directLocal && !viaTunnel && !hasValidConnectorToken) {
      if (!remoteCfg.lanAccessEnabled || !isPrivateLanIp(req)) {
        return sendJson(res, 403, { error: "Acesso pela rede local não autorizado." });
      }
    }

    const rawAuthSess = sessionManager.getSessionFromRequest(req);
    const extCheck = await canAllowExternalAccess(dataDir);
    const bootStatus = await getAuthBootstrapStatus(dataDir);
    const localNoAuthAllowed =
      directLocal && !remoteCfg.requireAuth && !bootStatus.needsBootstrap && !bootStatus.hasPendingPasswordChange;
    const authSess =
      rawAuthSess ||
      (localNoAuthAllowed
        ? {
            ...(await loadSession(dataDir)),
            userId: "local-admin",
            username: "admin",
            role: "administrador",
            roleLabel: ROLE_PERMISSIONS.administrador.label,
            permissions: { ...ROLE_PERMISSIONS.administrador },
            mustChangePassword: false,
            localNoAuth: true,
          }
        : null);
    const isPublicApi =
      pathname === "/api/auth/me" ||
      pathname === "/api/auth/login" ||
      pathname === "/api/auth/bootstrap" ||
      pathname === "/api/auth/logout" ||
      pathname === "/api/health" ||
      pathname === "/api/app-update" ||
      pathname === "/api/app-update/status" ||
      (pathname === "/api/app-update/apply" && directLocal && !remoteCfg.requireAuth);

    // Impedir acesso externo enquanto a senha padrão estiver ativa ou antes do provisionamento do administrador
    if (!directLocal && pathname.startsWith("/api/") && pathname !== "/api/auth/me" && pathname !== "/api/health" && pathname !== "/api/app-update" && !extCheck.allowed) {
      return sendJson(res, 403, { error: extCheck.reason, externalAccessBlocked: true });
    }

    // Exige sessão autenticada individual para qualquer requisição remota (rede local ou túnel HTTPS externo)
    // e para acesso local quando "Exigir autenticação local" estiver ativado.
    if (pathname.startsWith("/api/") && !isPublicApi && !authSess && (!directLocal || !bootStatus.needsBootstrap)) {
      return sendJson(res, bootStatus.hasPendingPasswordChange ? 403 : 401, { error: "Autenticação obrigatória. Faça login com seu usuário e senha.", authRequired: true });
    }

    // Se o usuário logado precisa trocar a senha padrão no primeiro acesso, bloqueia demais rotas da API
    if (
      authSess?.mustChangePassword &&
      pathname.startsWith("/api/") &&
      pathname !== "/api/auth/me" &&
      pathname !== "/api/auth/change-password" &&
      pathname !== "/api/auth/logout" &&
      pathname !== "/api/health" &&
      pathname !== "/api/app-update"
    ) {
      return sendJson(res, 403, { error: "Alteração obrigatória da senha padrão pendente no primeiro acesso.", mustChangePassword: true });
    }

    try {
      // === AUTENTICAÇÃO INDIVIDUAL E ACESSO MULTIPLATAFORMA ===
      if (pathname === "/api/auth/me" && method === "GET") {
        const boot = await getAuthBootstrapStatus(dataDir);
        return sendJson(res, 200, {
          authenticated: Boolean(rawAuthSess),
          requireAuth: Boolean(remoteCfg.requireAuth || !directLocal),
          needsBootstrap: boot.needsBootstrap,
          hasPendingPasswordChange: boot.hasPendingPasswordChange,
          externalAccessAllowed: extCheck.allowed,
          externalAccessBlockedReason: extCheck.reason,
          isRemoteRequest: !directLocal,
          viaTunnel,
          user: authSess
            ? {
                id: authSess.userId,
                username: authSess.username,
                displayName: authSess.operatorName,
                role: authSess.role,
                roleLabel: authSess.roleLabel,
                permissions: authSess.permissions,
                mustChangePassword: authSess.mustChangePassword,
              }
            : null,
        });
      }

      if (pathname === "/api/auth/bootstrap" && method === "POST") {
        if (!directLocal) {
          return sendJson(res, 403, { error: "O provisionamento inicial do Administrador deve ser feito localmente no servidor (127.0.0.1)." });
        }
        const body = await readJsonBody(req);
        const admin = await bootstrapAdminUser(body, dataDir);
        const sess = sessionManager.issueSessionForUser(admin);
        await appendAuditLog({
          category: "autenticacao",
          action: "provisionar_admin",
          actor: admin.displayName,
          message: `Administrador inicial "${admin.username}" provisionado com senha segura.`,
        }, dataDir);
        res.writeHead(201, {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
          "set-cookie": sessionManager.buildSetCookieHeader(sess.token, req),
        });
        return res.end(
          JSON.stringify({
            ok: true,
            user: {
              id: sess.userId,
              username: sess.username,
              displayName: sess.operatorName,
              role: sess.role,
              roleLabel: sess.roleLabel,
              permissions: sess.permissions,
              mustChangePassword: false,
            },
          }),
        );
      }

      if (pathname === "/api/auth/change-password" && method === "POST") {
        if (!authSess) {
          return sendJson(res, 401, { error: "Faça login antes de alterar sua senha." });
        }
        const body = await readJsonBody(req);
        const updated = await changeOwnPassword(
          {
            userId: authSess.userId,
            currentPassword: body.currentPassword,
            newPassword: body.newPassword,
          },
          dataDir,
        );
        sessionManager.markPasswordChanged(authSess.userId);
        await appendAuditLog({
          category: "autenticacao",
          action: "alterar_propria_senha",
          actor: updated.displayName,
          message: `Usuário "${updated.username}" concluiu a alteração de senha segura.`,
        }, dataDir);
        return sendJson(res, 200, { ok: true, user: updated });
      }

      if (pathname === "/api/auth/login" && method === "POST") {
        const body = await readJsonBody(req);
        try {
          const sess = await sessionManager.login({
            username: body.username,
            password: body.password,
            dataDir,
          });
          await appendAuditLog({
            category: "autenticacao",
            action: "login",
            actor: sess.operatorName,
            message: `Login efetuado por "${sess.username}" (${sess.roleLabel}) via ${viaTunnel ? "Túnel HTTPS" : directLocal ? "Localhost" : "Rede Local"}.`,
          }, dataDir);
          res.writeHead(200, {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "no-store",
            "set-cookie": sessionManager.buildSetCookieHeader(sess.token, req),
          });
          return res.end(
            JSON.stringify({
              ok: true,
              user: {
                id: sess.userId,
                username: sess.username,
                displayName: sess.operatorName,
                role: sess.role,
                roleLabel: sess.roleLabel,
                permissions: sess.permissions,
                mustChangePassword: sess.mustChangePassword,
              },
            }),
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Credenciais inválidas.";
          await appendAuditLog({
            level: "warn",
            category: "autenticacao",
            action: "login_falha",
            status: "erro",
            message: `Tentativa de login recusada para "${String(body.username || "").slice(0, 32)}".`,
          }, dataDir);
          return sendJson(res, 401, { error: msg });
        }
      }

      if (pathname === "/api/auth/logout" && method === "POST") {
        sessionManager.logoutRequest(req);
        res.writeHead(200, {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
          "set-cookie": sessionManager.buildSetCookieHeader("", req, { clear: true }),
        });
        return res.end(JSON.stringify({ ok: true }));
      }

      if (pathname === "/api/auth/users" && method === "GET") {
        const sess = await resolveRequestSession(req);
        if (sess.role !== "administrador") {
          return sendJson(res, 403, { error: "Apenas o perfil Administrador pode consultar usuários." });
        }
        return sendJson(res, 200, { users: await listAuthUsers(dataDir) });
      }

      if (pathname === "/api/auth/users" && method === "POST") {
        const sess = await resolveRequestSession(req);
        if (sess.role !== "administrador") {
          return sendJson(res, 403, { error: "Apenas o perfil Administrador pode cadastrar usuários." });
        }
        const body = await readJsonBody(req);
        const created = await createAuthUser(body, dataDir);
        await appendAuditLog({
          category: "autenticacao",
          action: "criar_usuario",
          actor: sess.operatorName,
          message: `Usuário "${created.username}" (${created.roleLabel}) criado.`,
        }, dataDir);
        return sendJson(res, 201, { ok: true, user: created });
      }

      const userPatchMatch = pathname.match(/^\/api\/auth\/users\/([a-f0-9-]+)$/);
      if (userPatchMatch && method === "PATCH") {
        const targetId = userPatchMatch[1];
        const sess = await resolveRequestSession(req);
        const isSelf = authSess && authSess.userId === targetId;
        if (sess.role !== "administrador" && !isSelf) {
          return sendJson(res, 403, { error: "Permissão negada para alterar este usuário." });
        }
        const body = await readJsonBody(req);
        const patch = sess.role === "administrador" ? body : { newPassword: body.newPassword };
        const updated = await updateAuthUser(targetId, patch, dataDir);
        await appendAuditLog({
          category: "autenticacao",
          action: "atualizar_usuario",
          actor: sess.operatorName,
          message: `Usuário "${updated.username}" atualizado (${updated.roleLabel}, ativo=${updated.active}).`,
        }, dataDir);
        return sendJson(res, 200, { ok: true, user: updated });
      }

      if (pathname === "/api/remote-access" && method === "GET") {
        const net = getLocalNetworkUrls(port);
        const cloudflaredPath = await findCloudflaredBinary(dataDir);
        const autoStart = await checkWindowsAutoStart();
        return sendJson(res, 200, {
          config: remoteCfg,
          network: net,
          tunnel: tunnelManager.getStatus(),
          cloudflaredAvailable: Boolean(cloudflaredPath),
          autoStart,
          activeSessions: sessionManager.activeCount(),
          externalAccessAllowed: extCheck.allowed,
          externalAccessBlockedReason: extCheck.reason,
        });
      }

      if (pathname === "/api/remote-access/config" && method === "POST") {
        const sess = await resolveRequestSession(req);
        if (sess.role !== "administrador") {
          return sendJson(res, 403, { error: "Apenas o perfil Administrador pode alterar o acesso multiplataforma." });
        }
        const body = await readJsonBody(req);
        const saved = await saveRemoteAccessConfig(body, dataDir);
        let autoStart = await checkWindowsAutoStart();
        if (body.autoStartWindows !== undefined) {
          autoStart = await configureWindowsAutoStart(Boolean(body.autoStartWindows));
        }
        await appendAuditLog({
          category: "seguranca",
          action: "configurar_acesso_remoto",
          actor: sess.operatorName,
          message: `Acesso multiplataforma atualizado (LAN=${saved.lanAccessEnabled}, Auth=${saved.requireAuth}, AutoStart=${saved.autoStartWindows}).`,
        }, dataDir);
        return sendJson(res, 200, { ok: true, config: saved, autoStart });
      }

      if (pathname === "/api/remote-access/tunnel/start" && method === "POST") {
        const sess = await resolveRequestSession(req);
        if (sess.role !== "administrador") {
          return sendJson(res, 403, { error: "Apenas o perfil Administrador pode ativar o túnel HTTPS externo." });
        }
        if (!extCheck.allowed) {
          return sendJson(res, 403, { error: extCheck.reason });
        }
        const st = await tunnelManager.start();
        await saveRemoteAccessConfig({ externalTunnelEnabled: true }, dataDir);
        await appendAuditLog({
          category: "seguranca",
          action: "ativar_tunel_https",
          actor: sess.operatorName,
          message: `Túnel HTTPS externo ativado (${st.publicUrl || st.status}).`,
        }, dataDir);
        return sendJson(res, 200, { ok: true, tunnel: st });
      }

      if (pathname === "/api/remote-access/tunnel/stop" && method === "POST") {
        const sess = await resolveRequestSession(req);
        if (sess.role !== "administrador") {
          return sendJson(res, 403, { error: "Apenas o perfil Administrador pode encerrar o túnel HTTPS externo." });
        }
        const st = tunnelManager.stop();
        await saveRemoteAccessConfig({ externalTunnelEnabled: false }, dataDir);
        await appendAuditLog({
          category: "seguranca",
          action: "desativar_tunel_https",
          actor: sess.operatorName,
          message: "Túnel HTTPS externo encerrado.",
        }, dataDir);
        return sendJson(res, 200, { ok: true, tunnel: st });
      }

      if (pathname === "/api/connector/identity" && method === "GET") {
        return sendJson(res, 200, await getPublicConnectorIdentity(dataDir));
      }

      if (pathname === "/api/connector/rotate-token" && method === "POST") {
        const sess = await resolveRequestSession(req);
        if (sess.role !== "administrador") {
          return sendJson(res, 403, { error: "Apenas o perfil Administrador pode rotacionar o token do conector." });
        }
        const rotated = await rotateConnectorToken(dataDir);
        await appendAuditLog({
          category: "seguranca",
          action: "rotacionar_token_conector",
          actor: sess.operatorName,
          message: `Token do conector local rotacionado (instalação ${rotated.installationId.slice(0, 8)}).`,
        }, dataDir);
        return sendJson(res, 200, { ok: true, ...rotated });
      }

      if (pathname === "/api/connector/settings" && method === "POST") {
        const sess = await resolveRequestSession(req);
        if (sess.role !== "administrador") {
          return sendJson(res, 403, { error: "Apenas o perfil Administrador pode alterar o conector." });
        }
        const body = await readJsonBody(req);
        const updated = await updateConnectorSettings(body, dataDir);
        return sendJson(res, 200, { ok: true, connector: updated });
      }

      if (pathname === "/api/ansg/compatibility" && method === "GET") {
        const params = await resolveSavedAnsgParams(dataDir);
        const report = await inspectAnsgCompatibility(params);
        return sendJson(res, 200, report);
      }

      // === API ROUTES ===
      if (pathname === "/api/app/exit" && method === "POST") {
        if (!directLocal) {
          return sendJson(res, 403, { error: "Encerramento do servidor permitido apenas no computador local." });
        }
        sendJson(res, 200, { ok: true, message: "Aplicativo encerrado com segurança." });
        if (process.platform === "win32") {
          try {
            const psCmd = "Get-Process msedge,chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like '*WDTECH Fiscal Manager*' } | ForEach-Object { [void]$_.CloseMainWindow() }";
            const child = spawn("powershell.exe", ["-NoProfile", "-WindowStyle", "Hidden", "-Command", psCmd], {
              detached: true,
              stdio: "ignore",
              windowsHide: true,
            });
            child.unref();
          } catch {
            // Melhor esforço para fechar janela --app no Windows
          }
        }
        setTimeout(() => {
          if (typeof server.requestExit === "function") {
            server.requestExit();
          }
        }, 350).unref();
        return;
      }

      if (pathname === "/api/app-update" && method === "GET") {
        const currentVersion = await getAppVersion();
        const force = url.searchParams.get("force") === "1" || url.searchParams.get("force") === "true";
        const updateStatus = await appUpdateChecker(currentVersion, { force });
        return sendJson(res, 200, updateStatus);
      }

      if (pathname === "/api/app-update/status" && method === "GET") {
        const status = await getInAppUpdateStatus(dataDir);
        return sendJson(res, 200, status);
      }

      if (pathname === "/api/app-update/apply" && method === "POST") {
        const allowLocalNoAuth = directLocal && !remoteCfg.requireAuth;
        if (!allowLocalNoAuth && (!authSess || authSess.role !== "administrador")) {
          return sendJson(res, 403, { error: "Apenas usuários com perfil Administrador podem aplicar atualizações do sistema." });
        }
        const currentVersion = await getAppVersion();
        const job = startInAppUpdate({
          checker: appUpdateChecker,
          currentVersion,
          appRoot: projectRoot,
          dataDir,
          port: Number(port) || 3170,
          onCompleted: async ({ currentVersion: fromVer, targetVersion: toVer, sha256 }) => {
            await appendAuditLog(
              {
                category: "sistema",
                action: "aplicar_atualizacao_app",
                actor: authSess?.operatorName || authSess?.username || "Operador Local",
                message: `Atualização in-app iniciada de v${fromVer} para v${toVer} (SHA-256 ${sha256.slice(0, 12)}…).`,
                meta: { fromVersion: fromVer, toVersion: toVer, sha256 },
              },
              dataDir,
            );
          },
        });
        return sendJson(res, 202, job);
      }

      if (pathname === "/api/health" && method === "GET") {
        const version = await getAppVersion();
        const config = await loadConfig(dataDir);
        const hasPassword = await hasProtectedPassword(dataDir);
        const ncm = await getNcmStatus(dataDir);
        const wp = await loadWritePolicy(dataDir);
        const writeActive = isErpWriteEnabled() || Boolean(wp.enabled && wp.authorizedFingerprint);
        const configured = Boolean(config.host && config.database && config.user && hasPassword && config.companyId);

        let connected = false;
        let companyRazaoSocial = "";
        let companyCnpj = "";

        if (configured) {
          const now = Date.now();
          if (now - healthAnsgCache.checkedAt < 15_000) {
            connected = healthAnsgCache.connected;
            companyRazaoSocial = healthAnsgCache.companyRazaoSocial;
            companyCnpj = healthAnsgCache.companyCnpj;
          } else {
            try {
              const params = await resolveSavedAnsgParams(dataDir);
              const emp = await getAnsgSelectedCompany(params, params.companyId);
              if (emp) {
                connected = true;
                companyRazaoSocial = emp.razaoSocial;
                companyCnpj = emp.cnpjFormatado;
              }
            } catch {
              connected = false;
            }
            healthAnsgCache = { checkedAt: now, connected, companyRazaoSocial, companyCnpj };
          }
        } else {
          healthAnsgCache = { checkedAt: 0, connected: false, companyRazaoSocial: "", companyCnpj: "" };
        }

        return sendJson(res, 200, {
          ok: true,
          app: "WDTECH Fiscal Manager",
          subtitle: "Inteligência Tributária Nacional",
          slogan: "A tecnologia em suas mãos.",
          version,
          commit,
          installationId: connectorIdentity.installationId,
          connectorLabel: connectorIdentity.connectorLabel,
          ansgWriteEnabled: writeActive,
          erpWriteEnabled: writeActive,
          authorizedFingerprint: wp.authorizedFingerprint || null,
          configured,
          connected,
          companyRazaoSocial,
          companyCnpj,
          companyName: companyRazaoSocial || config.companyName,
          companyId: config.companyId,
          ncmAvailable: ncm.available,
        });
      }

      if (pathname === "/api/session" && method === "GET") {
        const sess = await resolveRequestSession(req);
        return sendJson(res, 200, { operatorName: sess.operatorName, role: sess.role, roleLabel: sess.roleLabel, permissions: sess.permissions, ansgWritePolicy: "BLOQUEADO_PADRAO_ERP_WRITE_ENABLED_FALSE" });
      }

      if (pathname === "/api/session" && method === "POST") {
        if (authSess || !bootStatus.needsBootstrap) return sendJson(res, 403, { error: "O perfil é definido pelo usuário autenticado; solicite alterações ao administrador." });
        const body = await readJsonBody(req);
        const next = await saveSession({ operatorName: body.operatorName, role: body.role }, dataDir);
        await appendAuditLog({
          category: "seguranca",
          action: "atualizar_perfil",
          message: `Perfil local atualizado para ${next.operatorName} (${next.role}).`,
        }, dataDir);
        return sendJson(res, 200, next);
      }

      if (pathname === "/api/config" && method === "GET") {
        const config = await loadConfig(dataDir);
        const hasPassword = await hasProtectedPassword(dataDir);
        return sendJson(res, 200, { ...config, hasSavedPassword: hasPassword });
      }

      if (pathname === "/api/ansg/test" && method === "POST") {
        if (!(await resolveRequestSession(req)).permissions?.configureConnection) return sendJson(res, 403, { error: "Operação reservada ao administrador." });
        const body = await readJsonBody(req);
        let password = typeof body.password === "string" ? body.password : "";
        if (!password && body.useSavedPassword) {
          const saved = await loadProtectedPassword(dataDir);
          if (saved !== null) password = saved;
        }
        const params = {
          host: body.host || "127.0.0.1",
          port: Number(body.port) || 5432,
          database: body.database || "ansg",
          user: body.user || "postgres",
          password,
          sslMode: body.sslMode || "disable",
        };
        const result = await testAnsgConnection(params);
        let compatibility = null;
        try {
          compatibility = await inspectAnsgCompatibility(params);
        } catch {
          // compatibilidade opcional em caso de erro de leitura de catálogo
        }
        await appendAuditLog({
          category: "ansg",
          action: "testar_conexao",
          message: `Conexão somente leitura confirmada em ${params.host}:${params.port}/${result.database} (${result.companies.length} empresa(s)).`,
        }, dataDir);
        return sendJson(res, 200, { ...result, compatibility });
      }

      if (pathname === "/api/config/save" && method === "POST") {
        if (!(await resolveRequestSession(req)).permissions?.configureConnection) return sendJson(res, 403, { error: "Operação reservada ao administrador." });
        healthAnsgCache = { checkedAt: 0, connected: false, companyRazaoSocial: "", companyCnpj: "" };
        const body = await readJsonBody(req);
        const saved = await saveConfig({
          host: body.host,
          port: body.port,
          database: body.database,
          user: body.user,
          sslMode: body.sslMode,
          companyId: body.companyId,
          companyName: body.companyName,
          companyCnpj: body.companyCnpj,
        }, dataDir);

        if (typeof body.password === "string" && body.password.length > 0) {
          await saveProtectedPassword(dataDir, body.password);
        }
        const hasPassword = await hasProtectedPassword(dataDir);
        await appendAuditLog({
          category: "configuracao",
          action: "salvar_conexao",
          message: `Configuração salva para ${saved.host}:${saved.port}/${saved.database} · Empresa ${saved.companyName || saved.companyId || "não selecionada"}.`,
        }, dataDir);
        return sendJson(res, 200, { ok: true, config: { ...saved, hasSavedPassword: hasPassword } });
      }

      if (pathname === "/api/ansg/dashboard" && method === "GET") {
        const params = await resolveSavedAnsgParams(dataDir);
        const companyId = url.searchParams.get("companyId") || params.companyId;
        const data = await getAnsgDashboard(params, companyId);
        return sendJson(res, 200, data);
      }

      if (pathname === "/api/ansg/products" && method === "GET") {
        const params = await resolveSavedAnsgParams(dataDir);
        const companyId = url.searchParams.get("companyId") || params.companyId;
        const ncmByCode = await getNcmIndex(dataDir);
        const data = await searchAnsgProducts(params, companyId, {
          q: url.searchParams.get("q") || "",
          filter: url.searchParams.get("filter") || "todos",
          page: url.searchParams.get("page") || "1",
          pageSize: url.searchParams.get("pageSize") || "25",
        }, ncmByCode);
        return sendJson(res, 200, data);
      }

      const productMatch = pathname.match(/^\/api\/ansg\/products\/([0-9]+)$/);
      if (productMatch && method === "GET") {
        const params = await resolveSavedAnsgParams(dataDir);
        const companyId = url.searchParams.get("companyId") || params.companyId;
        const ncmByCode = await getNcmIndex(dataDir);
        const item = await getAnsgProductDetail(params, companyId, productMatch[1], ncmByCode);
        if (!item) return sendJson(res, 404, { error: "Produto não encontrado no ANSG." });
        return sendJson(res, 200, item);
      }

      if (pathname === "/api/ansg/cest" && method === "GET") {
        const params = await resolveSavedAnsgParams(dataDir);
        const items = await searchAnsgCest(params, url.searchParams.get("q") || "");
        return sendJson(res, 200, { items });
      }

      if (pathname === "/api/ansg/ibscbs" && method === "GET") {
        const params = await resolveSavedAnsgParams(dataDir);
        const data = await searchAnsgIbsCbs(params, {
          q: url.searchParams.get("q") || "",
          cst: url.searchParams.get("cst") || "",
        });
        return sendJson(res, 200, data);
      }

      if (pathname === "/api/fiscal/ncm/status" && method === "GET") {
        return sendJson(res, 200, await getNcmStatus(dataDir));
      }

      if (pathname === "/api/fiscal/ncm/sync" && method === "POST") {
        const result = await syncOfficialNcm(dataDir);
        await appendAuditLog({
          category: "ncm",
          action: "atualizar_tabela_oficial",
          message: `Tabela NCM oficial atualizada (${result.snapshot.count} códigos · ${result.published} · ${result.act}).`,
          meta: { sha256: result.snapshot.sha256 },
        }, dataDir);
        return sendJson(res, 200, { ok: true, ...result });
      }

      if (pathname === "/api/fiscal/ncm/search" && method === "GET") {
        const q = url.searchParams.get("q") || "";
        const limit = Number(url.searchParams.get("limit")) || 50;
        const result = await searchLocalNcm(q, limit, dataDir);
        return sendJson(res, 200, result);
      }



      if (pathname === "/api/fiscal/ncm/hierarchy" && method === "GET") {
        const code = url.searchParams.get("code") || "";
        return sendJson(res, 200, await getNcmHierarchy(code, dataDir));
      }

      if (pathname === "/api/fiscal/ncm/versions" && method === "GET") {
        const versions = await listNcmVersions(dataDir);
        return sendJson(res, 200, { versions });
      }

      if (pathname === "/api/fiscal/ncm/diff" && method === "GET") {
        const base = url.searchParams.get("base") || "";
        const target = url.searchParams.get("target") || "";
        const diff = await diffNcmVersions(base, target, dataDir);
        return sendJson(res, 200, diff);
      }

      if (pathname === "/api/sources" && method === "GET") {
        const force = url.searchParams.get("refresh") === "1";
        return sendJson(res, 200, await getOfficialSourcesStatus({ force }));
      }

      if (pathname === "/api/fiscal/cest/lookup" && method === "GET") {
        const ncm = url.searchParams.get("ncm") || "";
        const localCatalog = await loadLocalCestCatalog(dataDir);
        let ansgRows = [];
        try {
          const params = await resolveSavedAnsgParams(dataDir);
          if (ncm.trim()) ansgRows = await getAnsgCestByNcm(params, ncm);
        } catch {
          // ANSG optional for CEST lookup
        }
        const match = matchCestForNcm(ncm, localCatalog, ansgRows);
        return sendJson(res, 200, {
          ...match,
          segments: CONFAZ_CEST_SEGMENTS,
          localCatalog: localCatalog
            ? { count: localCatalog.count, act: localCatalog.act, importedAt: localCatalog.importedAt, sha256: localCatalog.sha256 }
            : null,
        });
      }

      if (pathname === "/api/fiscal/cest/import" && method === "POST") {
        const body = await readJsonBody(req, 12 * 1024 * 1024);
        const imported = await importLocalCestCatalog(body.entries, { act: body.act, source: body.source }, dataDir);
        await appendAuditLog({
          category: "cest",
          action: "importar_base_cest",
          message: `Base local CEST importada (${imported.count} registros · ${imported.act}).`,
          meta: { sha256: imported.sha256 },
        }, dataDir);
        return sendJson(res, 200, { ok: true, count: imported.count, sha256: imported.sha256, act: imported.act });
      }

      if (pathname === "/api/rtc/official/status" && method === "GET") {
        return sendJson(res, 200, await officialRtc.status());
      }
      if (pathname === "/api/rtc/official/inspect" && method === "POST") {
        const body = await readJsonBody(req);
        try {
          const profile = await getCompanyFiscalContext(await resolveSavedAnsgParams(dataDir), { dataDir, referenceDate: body.referenceDate });
          const result = await officialRtc.inspect({ ...body, regime: profile.fiscalContext.regime });
          return sendJson(res, 200, result);
        } catch (err) { return sendJson(res, 400, { error: err.message }); }
      }
      if (pathname === "/api/rtc/official/candidates" && method === "POST") {
        const body = await readJsonBody(req);
        try {
          const profile = await getCompanyFiscalContext(await resolveSavedAnsgParams(dataDir), { dataDir, referenceDate: body.referenceDate });
          const result = await officialRtc.candidates({ ...body, regime: profile.fiscalContext.regime });
          return sendJson(res, 200, result);
        } catch (err) { return sendJson(res, 400, { error: err.message }); }
      }
      if (pathname === "/api/rtc/official/calculate" && method === "POST") {
        const body = await readJsonBody(req);
        try {
          const profile = await getCompanyFiscalContext(await resolveSavedAnsgParams(dataDir), { dataDir, referenceDate: body.referenceDate });
          const result = await officialRtc.calculate({ ...body, regime: profile.fiscalContext.regime, crt: profile.crtAnsg });
          return sendJson(res, 200, result);
        } catch (err) { return sendJson(res, 400, { error: err.message }); }
      }

      if (pathname === "/api/rtc/official/error" && method === "GET") {
        try {
          const result = await officialRtc.getError(url.searchParams.get("engine") || "regular", url.searchParams.get("code"));
          return sendJson(res, 200, result);
        } catch (err) { return sendJson(res, err.status || 400, { error: err.message }); }
      }
      if (pathname === "/api/rtc/official/legal-bases" && method === "GET") {
        try {
          const result = await officialRtc.getLegalBases({ referenceDate:url.searchParams.get("referenceDate") });
          return sendJson(res, 200, result);
        } catch (err) { return sendJson(res, err.status || 400, { error: err.message }); }
      }
      if (pathname === "/api/rtc/official/reference-rates" && method === "GET") {
        try {
          const result = await officialRtc.getReferenceRates({
            referenceDate:url.searchParams.get("referenceDate"),
            ufCode:url.searchParams.get("ufCode"),
            municipalityCode:url.searchParams.get("municipalityCode"),
          });
          return sendJson(res, 200, result);
        } catch (err) { return sendJson(res, err.status || 400, { error: err.message }); }
      }
      if (pathname === "/api/rtc/official/base-unified" && method === "POST") {
        const body = await readJsonBody(req);
        try {
          const result = await officialRtc.calculateUnifiedBase(body.payload, body.kind || "nf-e");
          return sendJson(res, 200, result);
        } catch (err) { return sendJson(res, err.status || 400, { error: err.message }); }
      }
      if (pathname === "/api/rtc/official/xml/types" && method === "GET") {
        try {
          const result = await officialRtc.getXmlTypes(url.searchParams.get("action") || "generate");
          return sendJson(res, 200, result);
        } catch (err) { return sendJson(res, err.status || 400, { error: err.message }); }
      }
      if (pathname === "/api/rtc/official/xml/generate" && method === "POST") {
        const body = await readJsonBody(req);
        try {
          const result = await officialRtc.generateXml(body);
          return sendJson(res, 200, result);
        } catch (err) { return sendJson(res, err.status || 400, { error: err.message }); }
      }
      if (pathname === "/api/rtc/official/xml/validate" && method === "POST") {
        const body = await readJsonBody(req, 6 * 1024 * 1024);
        try {
          const result = await officialRtc.validateXml(body);
          return sendJson(res, 200, result);
        } catch (err) { return sendJson(res, err.status || 400, { error: err.message }); }
      }

      if (pathname === "/api/mit/analyze" && method === "POST") {
        const body = await readJsonBody(req);
        const referenceDate =
          typeof body.referenceDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.referenceDate)
            ? body.referenceDate
            : new Date().toISOString().slice(0, 10);

        let ncmCatalog = null;
        let ncmHierarchy = null;
        let ncmSnapshot = null;
        try {
          const loaded = await loadLocalNcm(dataDir);
          ncmCatalog = loaded.catalog;
          ncmHierarchy = loaded.hierarchy;
          ncmSnapshot = loaded.snapshot;
        } catch {
          // handled transparently as fonte_indisponivel
        }

        const cestLocalCatalog = await loadLocalCestCatalog(dataDir);
        let product = body.product && typeof body.product === "object" ? { ...body.product } : null;
        let matchedProducts = [];
        let ansgCestRows = [];

        if (!product && typeof body.query === "string" && body.query.trim()) {
          const term = body.query.trim();
          const digits = term.replace(/\D/g, "");
          let ansgParams = null;
          try {
            ansgParams = await resolveSavedAnsgParams(dataDir);
          } catch {
            // allow offline/manual MIT analysis when ANSG is not connected
          }

          if (ansgParams && ansgParams.companyId) {
            try {
              const found = await searchAnsgProducts(ansgParams, ansgParams.companyId, { q: term, page: 1, pageSize: 10 }, null);
              matchedProducts = found.items;
              if (found.items.length > 0) {
                product = found.items[0];
              }
            } catch {
              // fallback to structural analysis
            }
          }

          if (!product) {
            const isGtinLike = /^(?:\d{8}|\d{12,14})$/.test(digits) && term.replace(/\s/g, "") === digits;
            const isNcmLike = /^(?:\d{8}|\d{4}\.\d{2}\.\d{2})$/.test(term);
            product = {
              id: isGtinLike ? `EAN:${digits}` : isNcmLike ? `NCM:${digits}` : "CONSULTA_MANUAL",
              descricao: !isGtinLike && !isNcmLike ? term : "",
              ean: isGtinLike ? digits : "",
              ncm: isNcmLike ? digits : "",
              cest: "",
              cstIbsCbs: "",
              cClassTrib: "",
            };
          }
        }

        if (!product) {
          return sendJson(res, 400, { error: "Informe um termo de pesquisa (código, EAN, NCM ou descrição) ou um objeto product." });
        }

        const ncmDigits = String(product.ncm || "").replace(/\D/g, "");
        if (ncmDigits.length >= 2) {
          try {
            const ansgParams = await resolveSavedAnsgParams(dataDir);
            ansgCestRows = await getAnsgCestByNcm(ansgParams, ncmDigits);
          } catch {
            // optional
          }
        }

        let companyProfile = null;
        try {
          const cfg = await loadConfig(dataDir);
          if (cfg.companyId) companyProfile = await getCompanyFiscalContext(await resolveSavedAnsgParams(dataDir), { dataDir, referenceDate });
        } catch {
          // optional
        }

        const analysis = analyzeProductWithMit({
          product,
          ncmCatalog,
          ncmHierarchy,
          ncmSnapshot,
          cestLocalCatalog,
          ansgCestRows,
          companyProfile,
          referenceDate,
        });

        let officialRtcResult = null;
        if (/^\d{8}$/.test(String(product.ncm || "").replace(/\D/g, ""))) {
          try {
            officialRtcResult = await officialRtc.inspect({ ncm: String(product.ncm).replace(/\D/g,""), cst: product.cstIbsCbs, cClassTrib: product.cClassTrib, referenceDate, regime: companyProfile?.fiscalContext?.regime });
          } catch (err) { officialRtcResult = { status: "fonte_indisponivel", reason: err.message }; }
        }
        await appendAuditLog({
          category: "mit",
          action: "analise_fiscal",
          message: `MIT analisou "${analysis.produto.id || body.query || "consulta"}" -> ${analysis.classificacaoLabel}.`,
        }, dataDir);

        return sendJson(res, 200, {
          ...analysis,
          officialRtc: officialRtcResult,
          matchedProducts: matchedProducts.map((p) => ({
            id: p.id,
            descricao: p.descricao,
            ean: p.ean,
            ncm: p.ncm,
            cest: p.cest,
          })),
        });
      }

      if (pathname === "/api/audit/jobs" && method === "POST") {
        const body = await readJsonBody(req);
        const params = await resolveSavedAnsgParams(dataDir);
        const companyId = params.companyId;
        if (!companyId) return sendJson(res, 400, { error: "Selecione uma empresa em Configurações antes de iniciar a auditoria em massa." });
        let ncmCatalog = null;
        let ncmSnapshot = null;
        try {
          const loaded = await loadLocalNcm(dataDir);
          ncmCatalog = loaded.catalog;
          ncmSnapshot = loaded.snapshot;
        } catch {
          // allow mass audit even without NCM loaded, flagging accordingly
        }
        const cestLocalCatalog = await loadLocalCestCatalog(dataDir);
        const referenceDate = typeof body.referenceDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.referenceDate) ? body.referenceDate : new Date().toISOString().slice(0, 10);
        let companyRegime = "nao_confirmado";
        let companyRegimeLabel = null;
        try {
          const ctx = await getCompanyFiscalContext(params, { dataDir, referenceDate });
          const policy = resolveCompanyRegimePolicy({
            crt: ctx.crtAnsg,
            cnpj: ctx.cnpj,
            opcaoPeloSimples: ctx.opcaoPeloSimples ?? null,
            opcaoPeloMei: ctx.opcaoPeloMei ?? null,
            savedProfile: ctx,
            referenceDate,
          });
          companyRegime = ctx.fiscalContext?.regime || (policy.regimeId !== "regime_normal_crt3" ? policy.regimeId : "nao_confirmado");
          companyRegimeLabel = policy.regimeLabel || null;
        } catch {
          /* perfil pendente */
        }
        let rtcCatalog = null;
        try { rtcCatalog = (await loadLocalRtcCatalog(dataDir)).catalog; } catch { /* fonte indisponível */ }
        const started = startMassAuditJob({
          companyId,
          companyRegime,
          companyRegimeLabel,
          referenceDate,
          rtcCatalog,
          ncmCatalog,
          ncmSnapshot,
          cestLocalCatalog,
          dataDir,
          scanBatches: ({ onBatch, shouldCancel }) =>
            scanAnsgActiveProductsForAudit(params, companyId, {
              batchSize: 1000,
              onBatch,
              shouldCancel,
            }),
        });
        return sendJson(res, 202, started);
      }

      if (pathname === "/api/audit/export" && method === "GET") {
        const cfg = await loadConfig(dataDir);
        if (!cfg.companyId) return sendJson(res, 400, { error: "Nenhuma empresa selecionada." });
        const jobId = url.searchParams.get("jobId") || "";
        const source =
          (jobId ? getActiveMassAuditJob(jobId, cfg.companyId) : null) ||
          (await loadPersistedCompanyAudit(cfg.companyId, dataDir));
        if (!source) return sendJson(res, 404, { error: "Nenhuma auditoria encontrada para a empresa atual." });
        const filter = url.searchParams.get("filter") || "todos";
        const q = url.searchParams.get("q") || "";
        const format = (url.searchParams.get("format") || "csv").toLowerCase();
        const dateTag = new Date().toISOString().slice(0, 10);
        const safeFilter = filter.replace(/[^a-z0-9_-]/gi, "_");
        if (format === "json") {
          const payload = exportMassAuditJson(source, { filter, q });
          res.writeHead(200, {
            "content-type": "application/json; charset=utf-8",
            "content-disposition": `attachment; filename="auditoria-fiscal-emp${cfg.companyId}-${safeFilter}-${dateTag}.json"`,
            "cache-control": "no-store",
          });
          res.end(JSON.stringify(payload, null, 2));
          return;
        }
        const csv = exportMassAuditCsv(source, { filter, q });
        res.writeHead(200, {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="auditoria-fiscal-emp${cfg.companyId}-${safeFilter}-${dateTag}.csv"`,
          "cache-control": "no-store",
        });
        res.end(csv);
        return;
      }

      if (pathname === "/api/audit/latest" && method === "GET") {
        const cfg = await loadConfig(dataDir);
        if (!cfg.companyId) return sendJson(res, 200, { available: false, job: null });
        const saved = await loadPersistedCompanyAudit(cfg.companyId, dataDir);
        if (!saved) return sendJson(res, 200, { available: false, job: null });
        const view = getMassAuditJobView(saved, {
          filter: url.searchParams.get("filter") || "todos",
          q: url.searchParams.get("q") || "",
          page: Number(url.searchParams.get("page")) || 1,
          pageSize: Number(url.searchParams.get("pageSize")) || 25,
        });
        return sendJson(res, 200, { available: true, job: view });
      }

      const jobGetMatch = pathname.match(/^\/api\/audit\/jobs\/([a-f0-9-]+)$/);
      if (jobGetMatch && method === "GET") {
        const cfg = await loadConfig(dataDir);
        const job = getActiveMassAuditJob(jobGetMatch[1], cfg.companyId || undefined);
        if (!job) return sendJson(res, 404, { error: "Tarefa de auditoria não encontrada para a empresa atual." });
        const view = getMassAuditJobView(job, {
          filter: url.searchParams.get("filter") || "todos",
          q: url.searchParams.get("q") || "",
          page: Number(url.searchParams.get("page")) || 1,
          pageSize: Number(url.searchParams.get("pageSize")) || 25,
        });
        return sendJson(res, 200, view);
      }

      const jobCancelMatch = pathname.match(/^\/api\/audit\/jobs\/([a-f0-9-]+)\/cancel$/);
      if (jobCancelMatch && method === "POST") {
        const cancelled = cancelMassAuditJob(jobCancelMatch[1]);
        if (!cancelled) return sendJson(res, 404, { error: "Tarefa de auditoria não encontrada." });
        return sendJson(res, 200, cancelled);
      }

      if (pathname === "/api/fiscal/audit/batch" && method === "POST") {
        const body = await readJsonBody(req);
        const params = await resolveSavedAnsgParams(dataDir);
        const companyId = body.companyId || params.companyId;
        const page = Number(body.page) || 1;
        const pageSize = Math.min(Math.max(Number(body.pageSize) || 50, 1), 100);
        const filter = body.filter || "todos";
        const fetched = await searchAnsgProducts(params, companyId, { q: body.q || "", filter, page, pageSize }, null);
        const normalized = fetched.items.map((item) => ({
          id: item.id,
          description: item.descricao,
          ncm: item.ncm,
          gtin: item.ean,
          cest: item.cest,
          cst: item.cstIbsCbs,
          cClassTrib: item.cClassTrib,
        }));
        const report = await auditProductsWithLocalNcm(normalized, dataDir);
        await appendAuditLog({
          category: "auditoria",
          action: "auditar_lote",
          message: `Auditoria cadastral local executada em ${report.total} produto(s) da empresa ${companyId}.`,
        }, dataDir);
        return sendJson(res, 200, { ...report, totalEmpresa: fetched.total, page, pageSize });
      }

      if (pathname === "/api/logs" && method === "GET") {
        const limit = Number(url.searchParams.get("limit")) || 100;
        const logs = await readAuditLogs(limit, dataDir);
        return sendJson(res, 200, { logs });
      }

      if (pathname === "/api/reforma/overview" && method === "GET") {
        const rtcStatus = await getRtcCatalogStatus(dataDir);
        return sendJson(res, 200, {
          legalBase: LEGAL_BASE,
          schedule: TRANSITION_SCHEDULE,
          treatments: TAX_TREATMENTS,
          segments: COMMERCIAL_SEGMENTS,
          regimes: Object.values(COMPANY_REGIMES),
          rtcStatus,
        });
      }

      if (pathname === "/api/rtc/status" && method === "GET") {
        return sendJson(res, 200, await getRtcCatalogStatus(dataDir));
      }

      if (pathname === "/api/rtc/versions" && method === "GET") {
        return sendJson(res, 200, { versions: await listRtcVersions(dataDir) });
      }

      if (pathname === "/api/rtc/catalog" && method === "GET") {
        const q = (url.searchParams.get("q") || "").trim().toLowerCase();
        const cst = (url.searchParams.get("cst") || "").trim();
        const updateCfg = await loadUpdateConfig(dataDir).catch(() => null);
        const autoSync = updateCfg
          ? {
              enabled: Boolean(updateCfg.autoUpdateEnabled && Array.isArray(updateCfg.enabledSources) && updateCfg.enabledSources.includes("ibs_cbs")),
              dailyTime: updateCfg.dailyTime,
              nextRunAt: updateCfg.nextRunAt,
              lastRunAt: updateCfg.lastRunAt,
            }
          : null;
        try {
          const { snapshot, catalog } = await loadLocalRtcCatalog(dataDir);
          const classtribs = (catalog.classtribs || []).filter((item) => {
            if (cst && item.cst !== cst) return false;
            if (q) {
              return (
                item.cClassTrib.includes(q) ||
                item.cst.includes(q) ||
                item.nome.toLowerCase().includes(q) ||
                item.descricao.toLowerCase().includes(q) ||
                item.lc214.toLowerCase().includes(q)
              );
            }
            return true;
          });
          return sendJson(res, 200, {
            available: true,
            snapshot,
            autoSync,
            csts: catalog.csts || [],
            classtribs: classtribs.slice(0, 500),
            totalClassTribs: classtribs.length,
          });
        } catch {
          return sendJson(res, 200, {
            available: false,
            snapshot: null,
            autoSync,
            csts: [],
            classtribs: [],
            totalClassTribs: 0,
          });
        }
      }

      if (pathname === "/api/rtc/sync-official" && method === "POST") {
        const body = await readJsonBody(req).catch(() => ({}));
        const referenceDate =
          typeof body.referenceDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.referenceDate)
            ? body.referenceDate
            : new Date().toISOString().slice(0, 10);
        const synced = await syncOfficialRtcFromRfb({ dataDir, referenceDate, allowLocalFallback: true });
        await appendAuditLog(
          {
            category: "reforma",
            action: "sincronizar_rtc_rfb",
            message: `Tabelas IBS/CBS sincronizadas direto da Receita Federal (${synced.snapshot.cstCount} CSTs, ${synced.snapshot.cClassTribCount} cClassTribs · ${synced.version} · ${synced.origin === "rfb_online" ? "RFB Online" : "RFB Local"}).`,
            meta: { sha256: synced.snapshot.sha256, origin: synced.origin, diff: synced.diff },
          },
          dataDir,
        );
        return sendJson(res, 200, {
          ok: true,
          origin: synced.origin,
          fallbackUsed: synced.fallbackUsed,
          version: synced.version,
          publishedAt: synced.publishedAt,
          description: synced.description,
          snapshot: synced.snapshot,
          diff: synced.diff,
        });
      }

      if (pathname === "/api/rtc/import" && method === "POST") {
        const body = await readJsonBody(req, 16 * 1024 * 1024);
        const imported = await importRtcCatalog(body, {
          source: body.source || "Portal Nacional NF-e (importação local)",
          version: body.version || "IT 2025.002",
          publishedAt: body.publishedAt,
        }, dataDir);
        await appendAuditLog({
          category: "reforma",
          action: "importar_tabela_rtc",
          message: `Tabela oficial IBS/CBS importada (${imported.snapshot.cstCount} CSTs, ${imported.snapshot.cClassTribCount} cClassTribs · ${imported.snapshot.version}).`,
          meta: { sha256: imported.snapshot.sha256 },
        }, dataDir);
        return sendJson(res, 200, { ok: true, snapshot: imported.snapshot });
      }

      if (pathname === "/api/rtc/sync-ansg" && method === "POST") {
        const params = await resolveSavedAnsgParams(dataDir);
        const raw = await searchAnsgIbsCbs(params, { q: "", cst: "" });
        if (!raw.available) {
          return sendJson(res, 404, { error: "Tabelas tb_cst_ibs_cbs e tb_classtrib não encontradas nesta instância do ANSG." });
        }
        const imported = await importRtcCatalog(
          { csts: raw.csts, classtribs: raw.classtribs },
          { source: "ERP ANSG (public.tb_cst_ibs_cbs / public.tb_classtrib — leitura)", version: "ANSG-RO" },
          dataDir,
        );
        await appendAuditLog({
          category: "reforma",
          action: "sincronizar_rtc_ansg",
          message: `Catálogo CST/cClassTrib versionado a partir do ANSG (${imported.snapshot.cstCount} CSTs, ${imported.snapshot.cClassTribCount} cClassTribs).`,
          meta: { sha256: imported.snapshot.sha256 },
        }, dataDir);
        return sendJson(res, 200, { ok: true, snapshot: imported.snapshot });
      }

      if (pathname === "/api/reforma/simulate" && method === "POST") {
        const body = await readJsonBody(req);
        const sim = simulateReformaTax(body);
        await appendAuditLog({
          category: "simulador",
          action: "simular_reforma",
          message: sim.bloqueado
            ? `Simulação bloqueada por pendências (${sim.pendencias.length}) para data ${sim.referenceDate}.`
            : `Simulação executada (${sim.referenceDate} · CST ${sim.cstIbsCbs}/${sim.cClassTrib} · Total IBS/CBS R$ ${sim.resultado.totalTributosIbsCbs}).`,
        }, dataDir);
        return sendJson(res, 200, sim);
      }

      if (pathname === "/api/reforma/audit" && method === "POST") {
        const body = await readJsonBody(req);
        let rtcCatalog = null;
        let ncmCatalog = null;
        try { rtcCatalog = (await loadLocalRtcCatalog(dataDir)).catalog; } catch { /* optional */ }
        try { ncmCatalog = (await loadLocalNcm(dataDir)).catalog; } catch { /* optional */ }
        const cestLocalCatalog = await loadLocalCestCatalog(dataDir);
        let fiscalProfile = null;
        try { fiscalProfile = await getCompanyFiscalContext(await resolveSavedAnsgParams(dataDir), { dataDir, referenceDate: body.referenceDate }); } catch { /* contexto não confirmado */ }
        const report = evaluateReformaAudit({
          product: body.product || {},
          rtcCatalog,
          ncmCatalog,
          cestLocalCatalog,
          companyRegime: fiscalProfile?.fiscalContext?.regime || "nao_confirmado",
          documentType: body.documentType || "NFE",
          referenceDate: body.referenceDate || new Date().toISOString().slice(0, 10),
        });
        return sendJson(res, 200, report);
      }

      if (pathname === "/api/ansg/catalog" && method === "GET") {
        const params = await resolveSavedAnsgParams(dataDir);
        const catalog = await inspectAnsgFiscalCatalog(params);
        await appendAuditLog({
          category: "ansg",
          action: "inspecionar_catalogo",
          message: `Catálogo PostgreSQL ANSG inspecionado em leitura (${catalog.totalColumnsMapped} colunas fiscais, ${catalog.totalTriggersFound} triggers).`,
        }, dataDir);
        return sendJson(res, 200, catalog);
      }

      // === MISSÃO 04: CENTRAL NACIONAL DE ATUALIZAÇÕES ===
      if (pathname === "/api/central/summary" && method === "GET") {
        const [tables, updateConfig, notifs, library] = await Promise.all([
          getCentralTablesSummary(dataDir),
          loadUpdateConfig(dataDir),
          listNotifications({}, dataDir),
          searchDigitalLibrary({}, dataDir),
        ]);
        const importedDocs = library.items.filter((d) => d.tipo === "documento_importado");
        return sendJson(res, 200, {
          tables,
          updateConfig,
          notificationsUnread: notifs.unreadCount,
          normativasTotal: library.total,
          normativasAguardandoRevisao: importedDocs.length,
        });
      }

      if (pathname === "/api/central/update-config" && method === "GET") {
        return sendJson(res, 200, await loadUpdateConfig(dataDir));
      }

      if (pathname === "/api/central/update-config" && method === "POST") {
        const body = await readJsonBody(req);
        const launcherPath = join(projectRoot, "WDTECH-Fiscal-Manager.vbs");
        const saved = await saveUpdateConfig(body, { dataDir, launcherPath });
        await appendAuditLog({
          category: "central",
          action: "salvar_agendamento",
          message: `Configuração de atualização salva (automática: ${saved.autoUpdateEnabled ? "Sim" : "Não"}, horário: ${saved.dailyTime}, Windows: ${saved.runWithWindows ? "Sim" : "Não"}).`,
        }, dataDir);
        return sendJson(res, 200, saved);
      }

      if (pathname === "/api/central/ibge/sync" && method === "POST") {
        const synced = await syncIbgeMunicipios(dataDir);
        await appendAuditLog({
          category: "central",
          action: "sincronizar_ibge",
          message: `Tabela de Municípios IBGE sincronizada (${synced.snapshot.count} municípios · SHA-256 ${synced.snapshot.sha256.slice(0, 12)}…).`,
        }, dataDir);
        return sendJson(res, 200, { ok: true, ...synced });
      }

      if (pathname === "/api/central/update/run" && method === "POST") {
        const body = await readJsonBody(req);
        const targets = Array.isArray(body.targets) && body.targets.length ? body.targets : ["ncm", "ibs_cbs", "municipios_ibge", "fontes_oficiais"];
        const started = startUpdateRun({ targets, dataDir });
        return sendJson(res, 202, started);
      }

      const updGetMatch = pathname.match(/^\/api\/central\/update\/([a-f0-9-]+)$/);
      if (updGetMatch && method === "GET") {
        const run = getUpdateRun(updGetMatch[1]);
        if (!run) return sendJson(res, 404, { error: "Execução de atualização não encontrada." });
        return sendJson(res, 200, run);
      }

      const updCancelMatch = pathname.match(/^\/api\/central\/update\/([a-f0-9-]+)\/cancel$/);
      if (updCancelMatch && method === "POST") {
        const cancelled = cancelUpdateRun(updCancelMatch[1]);
        if (!cancelled) return sendJson(res, 404, { error: "Execução não encontrada." });
        return sendJson(res, 200, cancelled);
      }

      if (pathname === "/api/notifications" && method === "GET") {
        const data = await listNotifications({
          companyId: url.searchParams.get("companyId") || undefined,
          tributo: url.searchParams.get("tributo") || undefined,
          priority: url.searchParams.get("priority") || undefined,
          unreadOnly: url.searchParams.get("unreadOnly") === "1",
        }, dataDir);
        return sendJson(res, 200, data);
      }

      if (pathname === "/api/notifications/read" && method === "POST") {
        const body = await readJsonBody(req);
        return sendJson(res, 200, await markNotificationRead(body.id || "ALL", dataDir));
      }

      if (pathname === "/api/library" && method === "GET") {
        const data = await searchDigitalLibrary({
          q: url.searchParams.get("q") || "",
          ncm: url.searchParams.get("ncm") || "",
          vigenciaEstado: url.searchParams.get("vigenciaEstado") || "",
        }, dataDir);
        return sendJson(res, 200, data);
      }

      if (pathname === "/api/library/process" && method === "POST") {
        const body = await readJsonBody(req, 8 * 1024 * 1024);
        if (typeof body.content !== "string" || !body.content.trim()) {
          return sendJson(res, 400, { error: "Informe o conteúdo textual do documento normativo." });
        }
        const extracted = extractNormativeMetadata(body.content, {
          fileName: String(body.fileName || "normativa.txt").slice(0, 120),
          format: String(body.format || "txt").slice(0, 12),
        });
        await saveProcessedDocument(extracted, body.content, dataDir);
        await appendAuditLog({
          category: "biblioteca",
          action: "processar_normativa",
          message: `Documento "${extracted.normaIdentificada}" processado (${extracted.ncms.length} NCMs, ${extracted.artigos.length} artigos — aguardando revisão humana).`,
        }, dataDir);
        return sendJson(res, 200, extracted);
      }

      if (pathname === "/api/impact/jobs" && method === "POST") {
        const body = await readJsonBody(req);
        const params = await resolveSavedAnsgParams(dataDir);
        if (!params.companyId) return sendJson(res, 400, { error: "Selecione uma empresa em Configurações." });
        const started = startImpactAnalysisJob({
          companyId: params.companyId,
          affectedNcms: Array.isArray(body.affectedNcms) ? body.affectedNcms : [],
          futureNcms: Array.isArray(body.futureNcms) ? body.futureNcms : [],
          approvedNcms: Array.isArray(body.approvedNcms) ? body.approvedNcms : [],
          conflictingNcms: Array.isArray(body.conflictingNcms) ? body.conflictingNcms : [],
          dataDir,
          fetchPage: (page, pageSize) => searchAnsgProducts(params, params.companyId, { filter: "todos", page, pageSize }, null),
        });
        return sendJson(res, 202, started);
      }

      const impGetMatch = pathname.match(/^\/api\/impact\/jobs\/([a-f0-9-]+)$/);
      if (impGetMatch && method === "GET") {
        const cfg = await loadConfig(dataDir);
        const job = getImpactJob(impGetMatch[1], cfg.companyId || undefined, {
          page: Number(url.searchParams.get("page")) || 1,
          pageSize: Number(url.searchParams.get("pageSize")) || 25,
          statusFilter: url.searchParams.get("status") || "todos",
        });
        if (!job) return sendJson(res, 404, { error: "Análise de impacto não encontrada." });
        return sendJson(res, 200, job);
      }

      const impCancelMatch = pathname.match(/^\/api\/impact\/jobs\/([a-f0-9-]+)\/cancel$/);
      if (impCancelMatch && method === "POST") {
        const cancelled = cancelImpactJob(impCancelMatch[1]);
        if (!cancelled) return sendJson(res, 404, { error: "Análise de impacto não encontrada." });
        return sendJson(res, 200, cancelled);
      }

      // === MISSÃO 05: FILA DE APROVAÇÃO, BACKUPS E REVERSÃO ===
      if (pathname === "/api/proposals" && method === "GET") {
        const cfg = await loadConfig(dataDir);
        const companyId = url.searchParams.get("companyId") || cfg.companyId || "local";
        const status = url.searchParams.get("status") || "todos";
        const ws = await resolveEffectiveWriteState(dataDir, await resolveRequestSession(req));
        return sendJson(res, 200, {
          ...(await listProposals(companyId, { status }, dataDir)),
          erpWriteEnabled: ws.effectiveWriteEnabled,
          canCurrentUserExecute: ws.canCurrentUserExecute,
          blockReasons: ws.blockReasons,
        });
      }

      if (pathname === "/api/ansg/grade-impact" && method === "POST") {
        const body=await readJsonBody(req);
        const params=await resolveSavedAnsgParams(dataDir);
        const executor=createAnsgTransactionalExecutor(params);
        const grade=await executor.inspectGradeContext(params.companyId,body.productId);
        return sendJson(res,200,grade);
      }

      if (pathname === "/api/ansg/product-share-impact" && method === "POST") {
        const body = await readJsonBody(req);
        const params = await resolveSavedAnsgParams(dataDir);
        const executor = createAnsgTransactionalExecutor(params);
        const share = await executor.inspectProductShareContext(params.companyId, body.productId);
        return sendJson(res, 200, share);
      }

      // === CORREÇÃO INTELIGENTE DE NCM INTEGRADA AO IBS/CBS ===
      if (pathname === "/api/ncm-correction/policy" && method === "GET") {
        const upd = await loadUpdateConfig(dataDir);
        return sendJson(res, 200, { policy: normalizeNcmPreflightPolicy(upd.ncmPreflightPolicy) });
      }

      if (pathname === "/api/ncm-correction/policy" && method === "PUT") {
        if (!authSess || !authSess.permissions?.configureConnection) {
          return sendJson(res, 403, { error: "Permissão negada: apenas administrador pode alterar a política de correção de NCM." });
        }
        const body = await readJsonBody(req);
        const normalized = normalizeNcmPreflightPolicy(body.policy ?? body);
        const saved = await saveUpdateConfig({ ncmPreflightPolicy: normalized }, { dataDir });
        await appendAuditLog({
          category: "configuracao",
          action: "atualizar_politica_ncm",
          actor: authSess.operatorName,
          message: "Política de validação e correção inteligente de NCM atualizada.",
        }, dataDir);
        return sendJson(res, 200, { ok: true, policy: saved.ncmPreflightPolicy });
      }

      if (pathname === "/api/ncm-correction/latest" && method === "GET") {
        const cfg = await loadConfig(dataDir);
        const sess = await resolveRequestSession(req);
        const ws = await resolveEffectiveWriteState(dataDir, sess);
        const ncmStatus = await getNcmStatus(dataDir);
        const upd = await loadUpdateConfig(dataDir);
        const analysis = cfg.companyId ? await loadLatestNcmAnalysis(cfg.companyId, dataDir) : null;
        return sendJson(res, 200, {
          available: Boolean(analysis),
          analysis,
          ncmTableStatus: ncmStatus,
          policy: normalizeNcmPreflightPolicy(upd.ncmPreflightPolicy),
          erpWriteEnabled: ws.effectiveWriteEnabled,
          canCurrentUserExecute: ws.canCurrentUserExecute,
          blockReasons: ws.blockReasons,
        });
      }

      if (pathname === "/api/ncm-correction/jobs" && method === "POST") {
        const body = await readJsonBody(req);
        const sess = await resolveRequestSession(req);
        const params = await resolveSavedAnsgParams(dataDir);
        const productIds = Array.isArray(body.productIds) && body.productIds.length > 0 ? body.productIds : null;
        const referenceDate =
          typeof body.referenceDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.referenceDate)
            ? body.referenceDate
            : new Date().toISOString().slice(0, 10);
        const job = startNcmAnalysisJob({
          connParams: params,
          companyId: params.companyId,
          productIds,
          referenceDate,
          dataDir,
          actor: sess.operatorName,
        });
        return sendJson(res, 202, job);
      }

      const ncmJobMatch = pathname.match(/^\/api\/ncm-correction\/jobs\/([a-f0-9-]+)$/);
      if (ncmJobMatch && method === "GET") {
        const job = getNcmAnalysisJobView(ncmJobMatch[1]) || getNcmApplyJobView(ncmJobMatch[1]);
        if (!job) return sendJson(res, 404, { error: "Tarefa de correção de NCM não encontrada." });
        return sendJson(res, 200, job);
      }

      const ncmJobCancelMatch = pathname.match(/^\/api\/ncm-correction\/jobs\/([a-f0-9-]+)\/cancel$/);
      if (ncmJobCancelMatch && method === "POST") {
        const job = cancelNcmJob(ncmJobCancelMatch[1]);
        if (!job) return sendJson(res, 404, { error: "Tarefa de correção de NCM não encontrada." });
        return sendJson(res, 200, job);
      }

      if (pathname === "/api/ncm-correction/research" && method === "POST") {
        const body = await readJsonBody(req);
        if (!body.productId) return sendJson(res, 400, { error: "Informe productId para pesquisa detalhada de NCM." });
        const params = await resolveSavedAnsgParams(dataDir);
        const referenceDate =
          typeof body.referenceDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.referenceDate)
            ? body.referenceDate
            : new Date().toISOString().slice(0, 10);
        const result = await researchSingleProductNcm({
          connParams: params,
          companyId: params.companyId,
          productId: body.productId,
          customQuery: String(body.customQuery || "").trim(),
          referenceDate,
          dataDir,
        });
        return sendJson(res, 200, result);
      }

      if (pathname === "/api/ncm-correction/apply" && method === "POST") {
        if (!authSess || !authSess.permissions?.executeUpdate) {
          return sendJson(res, 403, { error: "Permissão negada: apenas operador autorizado ou administrador pode aplicar correções de NCM." });
        }
        const body = await readJsonBody(req);
        const dryRun = body.dryRun === true;
        const items = Array.isArray(body.items) ? body.items : [];
        if (items.length === 0) {
          return sendJson(res, 400, { error: "Selecione ao menos um produto com NCM válido para corrigir." });
        }
        const updCfg = await loadUpdateConfig(dataDir);
        const policy = normalizeNcmPreflightPolicy(updCfg.ncmPreflightPolicy);
        if (items.length > 1 && !policy.allowBulkCorrectionWithApproval) {
          return sendJson(res, 403, { error: "Correção em massa de NCM está desabilitada em Configurações." });
        }
        if (!dryRun && body.operatorApproved !== true) {
          return sendJson(res, 400, { error: "Aprovação explícita do operador é obrigatória antes de gravar no ANSG." });
        }

        const sess = await resolveRequestSession(req);
        const ws = await resolveEffectiveWriteState(dataDir, sess);
        if (!dryRun && (!ws.effectiveWriteEnabled || !ws.canCurrentUserExecute)) {
          return sendJson(res, 403, {
            error: `Gravação bloqueada pela política de segurança: ${ws.blockReasons.join(" ")}`,
            blockReasons: ws.blockReasons,
          });
        }
        const params = await resolveSavedAnsgParams(dataDir);
        const executor = createAnsgTransactionalExecutor(params, {
          authorizedFingerprint: process.env.ERP_AUTHORIZED_DB_FINGERPRINT || ws.policy?.authorizedFingerprint || "",
          authorizedClusterId: ws.policy?.authorizedClusterId || "",
        });
        const referenceDate =
          typeof body.referenceDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.referenceDate)
            ? body.referenceDate
            : new Date().toISOString().slice(0, 10);

        const company = await getAnsgSelectedCompany(params, params.companyId);
        const savedProfile = await loadSavedCompanyProfile(params.companyId, dataDir).catch(() => null);
        const regimePolicy = resolveCompanyRegimePolicy({
          crt: company?.crt,
          cnpj: company?.cnpj,
          savedProfile,
          referenceDate,
        });

        const job = startNcmApplyJob({
          companyId: params.companyId,
          items,
          executor,
          actor: sess.operatorName,
          role: sess.role,
          referenceDate,
          allowCreateMissingNcm: body.allowCreateMissingNcm === true,
          saveAsApprovedRule: body.saveAsApprovedRule !== false,
          applyIbsCbsAfter: body.applyIbsCbsAfter === true,
          dryRun,
          dataDir,
          env: { ...process.env, ERP_WRITE_ENABLED: ws.effectiveWriteEnabled ? "true" : "false" },
          regimePolicy,
        });
        return sendJson(res, 202, job);
      }

      if (pathname === "/api/ncm-correction/rules" && method === "GET") {
        const rules = await loadApprovedNcmRules(dataDir);
        return sendJson(res, 200, { total: rules.length, rules });
      }

      if (pathname === "/api/ncm-correction/export" && method === "GET") {
        const cfg = await loadConfig(dataDir);
        const format = (url.searchParams.get("format") || "csv").toLowerCase();
        const analysis = cfg.companyId ? await loadLatestNcmAnalysis(cfg.companyId, dataDir) : null;
        if (!analysis) {
          return sendJson(res, 404, { error: "Nenhuma análise de NCM encontrada para exportação. Execute a análise primeiro." });
        }
        if (format === "json") {
          const payload = JSON.stringify(analysis, null, 2);
          res.writeHead(200, {
            "content-type": "application/json; charset=utf-8",
            "content-disposition": `attachment; filename="correcao-ncm-empresa-${cfg.companyId}.json"`,
          });
          return res.end(payload);
        }
        const csv = exportNcmCorrectionCsv(analysis);
        res.writeHead(200, {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="correcao-ncm-empresa-${cfg.companyId}.csv"`,
        });
        return res.end(csv);
      }

      if (pathname === "/api/dfe-rules" && method === "GET") {
        const refDate = url.searchParams.get("referenceDate") || new Date().toISOString().slice(0, 10);
        const params = await resolveSavedAnsgParams(dataDir);
        const data = await inspectAnsgDfeRules(params, params.companyId, { referenceDate: refDate });
        return sendJson(res, 200, data);
      }

      if (pathname === "/api/dfe-rules/calculate-nt2026008" && method === "POST") {
        const body = await readJsonBody(req);
        const refDate =
          typeof body.referenceDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.referenceDate)
            ? body.referenceDate
            : new Date().toISOString().slice(0, 10);
        let ctxFromAnsg = null;
        if (body.useAnsgVigency !== false) {
          try {
            const params = await resolveSavedAnsgParams(dataDir);
            const dfe = await inspectAnsgDfeRules(params, params.companyId, { referenceDate: refDate });
            ctxFromAnsg = dfe.effectiveContext;
          } catch {
            ctxFromAnsg = null;
          }
        }
        const calc = calculateNt2026008Values({
          ...body,
          referenceDate: refDate,
          sumCbsPorFora:
            typeof body.sumCbsPorFora === "boolean" ? body.sumCbsPorFora : ctxFromAnsg?.sumCbsPorFora,
          sumIbsUfPorFora:
            typeof body.sumIbsUfPorFora === "boolean" ? body.sumIbsUfPorFora : ctxFromAnsg?.sumIbsUfPorFora,
          sumIbsMunPorFora:
            typeof body.sumIbsMunPorFora === "boolean" ? body.sumIbsMunPorFora : ctxFromAnsg?.sumIbsMunPorFora,
          exigeValorLiquidoSemTributos:
            typeof body.exigeValorLiquidoSemTributos === "boolean"
              ? body.exigeValorLiquidoSemTributos
              : ctxFromAnsg?.exigeValorLiquidoSemTributos,
        });
        return sendJson(res, 200, calc);
      }

      if (pathname === "/api/dfe-rules/recent-xmls" && method === "GET") {
        const limit = Number(url.searchParams.get("limit") || 15);
        const params = await resolveSavedAnsgParams(dataDir);
        const items = await listRecentAnsgXmls(params, params.companyId, { limit });
        return sendJson(res, 200, { total: items.length, items });
      }

      if (pathname === "/api/dfe-rules/audit-xml" && method === "POST") {
        const body = await readJsonBody(req);
        const refDate =
          typeof body.referenceDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.referenceDate)
            ? body.referenceDate
            : new Date().toISOString().slice(0, 10);
        const params = await resolveSavedAnsgParams(dataDir).catch(() => null);
        let xmlText = String(body.xml || "").trim();
        let sourceMeta = { origin: "manual", idXml: null, chave: null };
        if (!xmlText && body.idXml && params) {
          const loaded = await readAnsgXmlById(params, params.companyId, body.idXml);
          xmlText = loaded.xml;
          sourceMeta = { origin: "ansg", idXml: loaded.idXml, chave: loaded.chave };
        }
        let effectiveContext = null;
        if (params) {
          const dfe = await inspectAnsgDfeRules(params, params.companyId, { referenceDate: refDate }).catch(() => null);
          effectiveContext = dfe?.effectiveContext || null;
        }
        const audit = auditDfeXmlAgainstRules(xmlText, { effectiveContext, referenceDate: refDate });
        return sendJson(res, 200, { ...audit, source: sourceMeta });
      }

      if (pathname === "/api/ansg/config-trib" && method === "GET") {
        const params = await resolveSavedAnsgParams(dataDir);
        const sess = await resolveRequestSession(req);
        const ws = await resolveEffectiveWriteState(dataDir, sess);
        const refDate = url.searchParams.get("referenceDate") || undefined;
        const data = await listNereusConfigTrib(params, params.companyId, { dataDir, referenceDate: refDate });
        return sendJson(res, 200, {
          ...data,
          erpWriteEnabled: ws.effectiveWriteEnabled,
          canCurrentUserExecute: ws.canCurrentUserExecute,
          blockReasons: ws.blockReasons,
        });
      }

      if (pathname === "/api/ansg/config-trib/generate" && method === "POST") {
        const body = await readJsonBody(req);
        const dryRun = body.dryRun !== false;
        const sess = await resolveRequestSession(req);
        const ws = await resolveEffectiveWriteState(dataDir, sess);
        if (!dryRun) {
          if (!sess.permissions?.executeUpdate) {
            return sendJson(res, 403, { error: `Permissão negada: perfil "${sess.roleLabel}" não pode gravar Configurações Tributárias no ANSG.` });
          }
          if (!ws.effectiveWriteEnabled || !ws.canCurrentUserExecute) {
            return sendJson(res, 403, {
              error: `Gravação bloqueada pela política de segurança: ${ws.blockReasons.join(" ")}`,
              blockReasons: ws.blockReasons,
            });
          }
        }
        const params = await resolveSavedAnsgParams(dataDir);
        const result = await generateNereusConfigTrib(params, {
          companyId: params.companyId,
          modo: body.modo || "AMBOS",
          referenceDate: body.referenceDate || undefined,
          regimeOverride: body.regimeOverride || null,
          dryRun,
          atualizarGrades: body.atualizarGrades === true,
          validarComRfb: body.validarComRfb !== false,
          authorizedFingerprint: process.env.ERP_AUTHORIZED_DB_FINGERPRINT || ws.policy?.authorizedFingerprint || "",
          authorizedClusterId: ws.policy?.authorizedClusterId || "",
          dataDir,
        });
        await appendAuditLog({
          category: "config_trib",
          action: dryRun ? "simular_config_trib_nereus" : "gravar_config_trib_nereus",
          actor: sess.operatorName,
          message: result.mensagem,
          meta: {
            modo: result.modo,
            configsCriadas: result.configsCriadas,
            configsReutilizadas: result.configsReutilizadas,
            detalhesNcmInseridos: result.detalhesNcmInseridos,
            detalhesProdInseridos: result.detalhesProdInseridos,
            gradesAtualizadas: result.gradesAtualizadas,
          },
        }, dataDir);
        return sendJson(res, 200, result);
      }

      if (pathname === "/api/ansg/config-trib/jobs" && method === "POST") {
        const body = await readJsonBody(req);
        const dryRun = body.dryRun !== false;
        const sess = await resolveRequestSession(req);
        const ws = await resolveEffectiveWriteState(dataDir, sess);
        if (!dryRun) {
          if (!sess.permissions?.executeUpdate) {
            return sendJson(res, 403, { error: `Permissão negada: perfil "${sess.roleLabel}" não pode gravar Configurações Tributárias no ANSG.` });
          }
          if (!ws.effectiveWriteEnabled || !ws.canCurrentUserExecute) {
            return sendJson(res, 403, {
              error: `Gravação bloqueada pela política de segurança: ${ws.blockReasons.join(" ")}`,
              blockReasons: ws.blockReasons,
            });
          }
        }
        const params = await resolveSavedAnsgParams(dataDir);
        const job = startNereusConfigTribJob(
          params,
          {
            companyId: params.companyId,
            modo: body.modo || "AMBOS",
            referenceDate: body.referenceDate || undefined,
            regimeOverride: body.regimeOverride || null,
            dryRun,
            atualizarGrades: body.atualizarGrades === true,
            validarComRfb: body.validarComRfb !== false,
            authorizedFingerprint: process.env.ERP_AUTHORIZED_DB_FINGERPRINT || ws.policy?.authorizedFingerprint || "",
            authorizedClusterId: ws.policy?.authorizedClusterId || "",
            dataDir,
          },
          async (err, result) => {
            if (err) {
              await appendAuditLog({
                level: "error",
                category: "config_trib",
                action: dryRun ? "simular_config_trib_nereus" : "gravar_config_trib_nereus",
                status: "erro",
                actor: sess.operatorName,
                message: err instanceof Error ? err.message : "Erro ao processar Configuração Tributária Nereus.",
              }, dataDir);
            } else if (result) {
              await appendAuditLog({
                category: "config_trib",
                action: dryRun ? "simular_config_trib_nereus" : "gravar_config_trib_nereus",
                actor: sess.operatorName,
                message: result.mensagem,
                meta: {
                  modo: result.modo,
                  configsCriadas: result.configsCriadas,
                  configsReutilizadas: result.configsReutilizadas,
                  detalhesNcmInseridos: result.detalhesNcmInseridos,
                  detalhesProdInseridos: result.detalhesProdInseridos,
                  gradesAtualizadas: result.gradesAtualizadas,
                },
              }, dataDir);
            }
          },
        );
        return sendJson(res, 202, job);
      }

      const cfgTribJobMatch = pathname.match(/^\/api\/ansg\/config-trib\/jobs\/([a-f0-9-]+)$/);
      if (cfgTribJobMatch && method === "GET") {
        const job = getNereusConfigTribJob(cfgTribJobMatch[1]);
        if (!job) return sendJson(res, 404, { error: "Tarefa de atualização Nereus não encontrada." });
        return sendJson(res, 200, job);
      }

      if (pathname === "/api/proposals" && method === "POST") {
        const body = await readJsonBody(req);
        const cfg = await loadConfig(dataDir);
        const sess = await resolveRequestSession(req);
        if (!sess.permissions?.createProposal) {
          return sendJson(res, 403, { error: `Permissão negada: perfil "${sess.roleLabel}" não pode criar propostas fiscais.` });
        }
        const companyId = String(cfg.companyId || "");
        if (!companyId || (body.companyId && String(body.companyId)!==companyId)) return sendJson(res,400,{error:"Selecione a empresa correspondente ao ANSG conectado."});
        let authorizedGradeScope = null;
        let sharedGroupImpact = [];
        if (Array.isArray(body.changes) && body.changes.some(c=>["cstIbsCbs","cClassTrib"].includes(c.field))) {
          const params=await resolveSavedAnsgParams(dataDir);
          const grade=await createAnsgTransactionalExecutor(params).inspectGradeContext(companyId,body.productId);
          if (!grade?.activeLines?.length) return sendJson(res,400,{error:"Produto sem grade ativa."});
          if (grade.sharedCompaniesCount>1 || (grade.sharedProductsCount>1 && !grade.isHomogeneousNcm)) return sendJson(res,409,{error:"Grade com empresas ou NCMs distintos; não altere todos os produtos sem separar as regras no ERP."});
          if(grade.sharedProductsCount>1){
            if(body.changes.some(c=>c.field==="ncm" && String(c.beforeValue)!==String(c.afterValue))) return sendJson(res,409,{error:"Para grade compartilhada, atualize o NCM separadamente."});
            if(body.authorizedGradeScope!==grade.scopeHash) return sendJson(res,409,{error:"Confirme o impacto da grade compartilhada e gere a proposta novamente."});
            authorizedGradeScope=grade.scopeHash;
            sharedGroupImpact=[`Grade ${grade.idGradeTrib}: ${grade.sharedProductsCount} produtos`];
          }
        }
        const created = await createProposal({ ...body, companyId, authorizedGradeScope, sharedGroupImpact, actor: sess.operatorName }, dataDir);
        await appendAuditLog({
          category: "propostas",
          action: "criar_proposta",
          actor: sess.operatorName,
          message: `Proposta ${created.id.slice(0, 8)} criada para produto ${created.productId} (${created.status}).`,
        }, dataDir);
        return sendJson(res, 201, created);
      }

      const propApproveMatch = pathname.match(/^\/api\/proposals\/([a-f0-9-]+)\/approve$/);
      if (propApproveMatch && method === "POST") {
        if (!(await resolveRequestSession(req)).permissions?.approveProposal) return sendJson(res, 403, { error: "Permissão negada para aprovar proposta." });
        const cfg = await loadConfig(dataDir);
        const sess = await resolveRequestSession(req);
        const companyId = cfg.companyId || "local";
        const approved = await approveProposal(companyId, propApproveMatch[1], { actor: sess.operatorName, role: sess.role }, dataDir);
        await appendAuditLog({
          category: "propostas",
          action: "aprovar_proposta",
          actor: sess.operatorName,
          message: `Proposta ${approved.id.slice(0, 8)} aprovada por ${sess.operatorName}.`,
        }, dataDir);
        return sendJson(res, 200, approved);
      }

      const propRejectMatch = pathname.match(/^\/api\/proposals\/([a-f0-9-]+)\/reject$/);
      if (propRejectMatch && method === "POST") {
        if (!(await resolveRequestSession(req)).permissions?.approveProposal) return sendJson(res, 403, { error: "Permissão negada para rejeitar proposta." });
        const body = await readJsonBody(req);
        const cfg = await loadConfig(dataDir);
        const sess = await resolveRequestSession(req);
        const companyId = cfg.companyId || "local";
        const rejected = await rejectProposal(companyId, propRejectMatch[1], { actor: sess.operatorName, reason: body.reason }, dataDir);
        return sendJson(res, 200, rejected);
      }

      const propExecMatch = pathname.match(/^\/api\/proposals\/([a-f0-9-]+)\/(simulate|apply)$/);
      if (propExecMatch && method === "POST") {
        if (!authSess || !authSess.permissions?.executeUpdate) return sendJson(res, 403, { error: "Operação fiscal exige autenticação e permissão de execução." });
        const [, propId, action] = propExecMatch;
        const dryRun = action === "simulate";
        const cfg = await loadConfig(dataDir);
        const sess = await resolveRequestSession(req);
        const companyId = cfg.companyId || "local";

        const ws = await resolveEffectiveWriteState(dataDir, await resolveRequestSession(req));
        if (!dryRun && !ws.effectiveWriteEnabled) {
          return sendJson(res, 403, {
            error: `Gravação bloqueada pela política de segurança: ${ws.blockReasons.join(" ")}`,
            blockReasons: ws.blockReasons,
          });
        }
        const effectiveWriteEnv = {
          ...process.env,
          ERP_WRITE_ENABLED: ws.effectiveWriteEnabled ? "true" : "false",
        };
        let executor;
        try {
          const params = await resolveSavedAnsgParams(dataDir);
          executor = createAnsgTransactionalExecutor(params, {
            authorizedFingerprint: process.env.ERP_AUTHORIZED_DB_FINGERPRINT || ws.policy.authorizedFingerprint || "",
            authorizedClusterId: ws.policy.authorizedClusterId || "",
          });
        } catch {
          return sendJson(res, 400, { error: "Conecte-se ao ANSG real antes de simular ou aplicar a proposta. Nenhuma validação fictícia será executada." });
        }

        const result = await applyApprovedProposal({
          companyId,
          proposalId: propId,
          actor: sess.operatorName,
          role: sess.role,
          executor,
          dryRun,
          dataDir,
          env: effectiveWriteEnv,
          validateNcm: async ({ changes, currentRecord, referenceDate }) => {
            if (!requiresNcmPreflight(changes)) return null;
            const status = await getNcmStatus(dataDir);
            if (!status.available || status.ageHours >= 24) await syncOfficialNcm(dataDir);
            const { catalog } = await loadLocalNcm(dataDir);
            return validateNcmPreflight({ changes, currentRecord, catalog, referenceDate });
          },
        });
        return sendJson(res, 200, result);
      }



      if (pathname === "/api/backups" && method === "GET") {
        const cfg = await loadConfig(dataDir);
        const ws = await resolveEffectiveWriteState(dataDir, await resolveRequestSession(req));
        const backups = await listBackups(cfg.companyId || undefined, dataDir);
        return sendJson(res, 200, {
          backups,
          erpWriteEnabled: ws.effectiveWriteEnabled,
          canCurrentUserExecute: ws.canCurrentUserExecute,
          blockReasons: ws.blockReasons,
        });
      }

      if (pathname === "/api/company/profile" && method === "GET") {
        let profile = null;
        try { profile = await getCompanyFiscalContext(await resolveSavedAnsgParams(dataDir), { dataDir, referenceDate: url.searchParams.get("referenceDate") || undefined }); } catch { /* conexão ainda não configurada */ }
        return sendJson(res, 200, { available: Boolean(profile), profile });
      }

      if (pathname === "/api/company/regime" && method === "POST") {
        if (!authSess || !authSess.permissions?.configureConnection) return sendJson(res, 403, { error: "Confirmação fiscal reservada ao administrador." });
        const body = await readJsonBody(req);
        const profile = await confirmCompanyFiscalRegime(await resolveSavedAnsgParams(dataDir), body, { dataDir, actor: authSess.operatorName });
        await appendAuditLog({ category: "empresa", action: "confirmar_regime_fiscal", actor: authSess.operatorName, message: `Regime ${body.regime} confirmado para ${body.validFrom} a ${body.validTo}.` }, dataDir);
        return sendJson(res, 200, { ok: true, profile });
      }

      if (pathname === "/api/company/profile/sync" && method === "POST") {
        const params = await resolveSavedAnsgParams(dataDir);
        const profile = await syncCompanyFiscalProfile(params, { dataDir });
        await appendAuditLog({
          category: "empresa",
          action: "sincronizar_perfil_fiscal",
          message: `Perfil fiscal sincronizado para CNPJ ${profile.cnpjFormatado} (${profile.uf}/${profile.municipio}) · CNAE ${profile.cnaePrincipal?.codigoFormatado || "—"}.`,
        }, dataDir);
        return sendJson(res, 200, { ok: true, profile });
      }

      if (pathname === "/api/cnae/search" && method === "GET") {
        const q = url.searchParams.get("q") || "";
        const limit = Number(url.searchParams.get("limit") || 30);
        const result = await searchCnaeCatalog(q, { dataDir, limit });
        return sendJson(res, 200, result);
      }



      if (pathname === "/api/write-policy" && method === "GET") {
        const ws = await resolveEffectiveWriteState(dataDir, await resolveRequestSession(req));
        return sendJson(res, 200, ws);
      }

      if (pathname === "/api/write-policy/verify-backup" && method === "POST") {
        if (!authSess || !(await resolveRequestSession(req)).permissions?.configureConnection) return sendJson(res, 403, { error: "Operação reservada ao administrador." });
        const body = await readJsonBody(req);
        const params = await resolveSavedAnsgParams(dataDir);
        const verified = await verifyOrCreatePgBackup(params, { forceNew: Boolean(body.forceNew), dataDir });
        await appendAuditLog({
          category: "backup",
          action: "verificar_pg_backup",
          message: `Backup PostgreSQL verificado (${verified.tocEntries} objetos TOC, ${verified.sizeMB} MB).`,
        }, dataDir);
        return sendJson(res, 200, verified);
      }

      if (pathname === "/api/write-policy/enable" && method === "POST") {
        if (!authSess || !(await resolveRequestSession(req)).permissions?.configureConnection) return sendJson(res, 403, { error: "Operação reservada ao administrador." });
        const sess = await resolveRequestSession(req);
        const params = await resolveSavedAnsgParams(dataDir);
        const identity = await getAnsgDatabaseIdentity(params);
        const updated = await enableWritePolicy({
          identity,
          companyId: params.companyId,
          actor: sess.operatorName,
          role: sess.role,
          dataDir,
        });
        await appendAuditLog({
          category: "seguranca",
          action: "ativar_gravacao_fiscal",
          actor: sess.operatorName,
          message: `Gravação fiscal ativada exclusivamente para ${identity.fingerprint} (Cluster ${identity.clusterId}).`,
        }, dataDir);
        return sendJson(res, 200, { ok: true, policy: updated, identity });
      }

      if (pathname === "/api/write-policy/disable" && method === "POST") {
        if (!authSess || !(await resolveRequestSession(req)).permissions?.configureConnection) return sendJson(res, 403, { error: "Operação reservada ao administrador." });
        const sess = await resolveRequestSession(req);
        const updated = await disableWritePolicy({ dataDir });
        await appendAuditLog({
          category: "seguranca",
          action: "bloquear_gravacao_fiscal",
          actor: sess.operatorName,
          message: "Gravação fiscal bloqueada pelo operador (modo somente leitura restaurado).",
        }, dataDir);
        return sendJson(res, 200, { ok: true, policy: updated });
      }

      if (pathname === "/api/diagnostics" && method === "GET") {
        const version = await getAppVersion();
        const checkSources = url.searchParams.get("sources") === "1";
        const diag = await runSystemDiagnostics({ dataDir, appVersion: version, commit, checkSources });
        return sendJson(res, 200, diag);
      }

      if (pathname === "/api/diagnostics/export" && method === "GET") {
        const version = await getAppVersion();
        const diag = await runSystemDiagnostics({ dataDir, appVersion: version, commit, checkSources: false });
        res.writeHead(200, {
          "content-type": "application/json; charset=utf-8",
          "content-disposition": `attachment; filename="wdtech-diagnostico-${new Date().toISOString().slice(0, 10)}.json"`,
          "cache-control": "no-store",
        });
        return res.end(JSON.stringify(diag, null, 2));
      }

      const revMatch = pathname.match(/^\/api\/revert\/([a-f0-9-]+)\/(simulate|apply)$/);
      if (revMatch && method === "POST") {
        if (!authSess || !authSess.permissions?.requestRevert) return sendJson(res, 403, { error: "Operação fiscal exige autenticação e permissão de execução." });
        const [, execId, action] = revMatch;
        const dryRun = action === "simulate";
        const cfg = await loadConfig(dataDir);
        const sess = await resolveRequestSession(req);
        const companyId = cfg.companyId || "local";
        const params = await resolveSavedAnsgParams(dataDir);
        const ws = await resolveEffectiveWriteState(dataDir, await resolveRequestSession(req));
        if (!dryRun && !ws.effectiveWriteEnabled) {
          return sendJson(res, 403, {
            error: `Reversão bloqueada pela política de segurança: ${ws.blockReasons.join(" ")}`,
            blockReasons: ws.blockReasons,
          });
        }
        const effectiveWriteEnv = {
          ...process.env,
          ERP_WRITE_ENABLED: ws.effectiveWriteEnabled ? "true" : "false",
        };
        const executor = createAnsgTransactionalExecutor(params, {
          authorizedFingerprint: process.env.ERP_AUTHORIZED_DB_FINGERPRINT || ws.policy.authorizedFingerprint || "",
          authorizedClusterId: ws.policy.authorizedClusterId || "",
        });
        const result = await revertExecution({
          executionId: execId,
          companyId,
          actor: sess.operatorName,
          role: sess.role,
          executor,
          dryRun,
          env: effectiveWriteEnv,
          dataDir,
        });
        return sendJson(res, 200, result);
      }



      if (pathname === "/api/reports/export" && method === "GET") {
        const type = url.searchParams.get("type") || "historico_fontes";
        const format = url.searchParams.get("format") || "csv";
        const [cfg, sess, tables, logs, lib, audit] = await Promise.all([
          loadConfig(dataDir),
          resolveRequestSession(req),
          getCentralTablesSummary(dataDir),
          readAuditLogs(200, dataDir),
          searchDigitalLibrary({}, dataDir),
          loadConfig(dataDir).then((c) => (c.companyId ? loadPersistedCompanyAudit(c.companyId, dataDir) : null)),
        ]);

        let title = "Histórico das Fontes Governamentais";
        let columns = [];
        let rows = [];

        if (type === "novas_normativas" || type === "vigencia_futura") {
          title = type === "vigencia_futura" ? "Alterações com Vigência Futura" : "Novas Normativas e Base Legal";
          columns = [
            { key: "norma", label: "Normativa" },
            { key: "orgao", label: "Órgão Emissor" },
            { key: "publicacao", label: "Publicação" },
            { key: "vigencia", label: "Vigência" },
            { key: "vigenciaEstado", label: "Estado" },
          ];
          rows = type === "vigencia_futura"
            ? lib.items.filter((i) => i.vigenciaEstado === "vigencia_futura" || i.vigenciaEstado === "transicao")
            : lib.items;
        } else if (type === "divergencias" || type === "pendencias" || type === "produtos_afetados") {
          title =
            type === "divergencias"
              ? "Divergências Fiscais Identificadas"
              : type === "pendencias"
                ? "Pendências de Classificação Fiscal"
                : "Produtos Potencialmente Afetados";
          columns = [
            { key: "id", label: "Código" },
            { key: "descricao", label: "Descrição" },
            { key: "ean", label: "EAN" },
            { key: "ncm", label: "NCM" },
            { key: "cest", label: "CEST" },
            { key: "status", label: "Situação" },
          ];
          rows = (audit?.rows || []).filter((r) => (type === "divergencias" ? r.status === "divergencia_identificada" : true)).slice(0, 1000);
        } else if (type === "propostas" || type === "aprovadas" || type === "atualizados") {
          const propList = await listProposals(cfg.companyId || "local", {}, dataDir);
          title =
            type === "propostas"
              ? "Alterações Fiscais Propostas"
              : type === "aprovadas"
                ? "Alterações Fiscais Aprovadas"
                : "Produtos Atualizados";
          columns = [
            { key: "productId", label: "Código" },
            { key: "productDescription", label: "Descrição" },
            { key: "effectiveDate", label: "Vigência" },
            { key: "legalBasis", label: "Fundamento Legal" },
            { key: "status", label: "Situação" },
          ];
          rows = propList.items.filter((p) =>
            type === "aprovadas" ? p.status === "aprovada" : type === "atualizados" ? p.status === "aplicada" : true,
          );
        } else if (type === "historico_reversao") {
          const bks = await listBackups(cfg.companyId || undefined, dataDir);
          title = "Histórico de Backups e Reversões";
          columns = [
            { key: "executionId", label: "Execução" },
            { key: "operationType", label: "Operação" },
            { key: "actor", label: "Responsável" },
            { key: "createdAt", label: "Data/Hora" },
            { key: "recordCount", label: "Registros" },
            { key: "sha256", label: "Hash SHA-256" },
          ];
          rows = bks;
        } else if (type === "falhas_sincronizacao") {
          title = "Falhas de Sincronização e Logs Técnicos";
          columns = [
            { key: "timestamp", label: "Data/Hora" },
            { key: "category", label: "Categoria" },
            { key: "action", label: "Ação" },
            { key: "status", label: "Status" },
            { key: "message", label: "Mensagem" },
          ];
          rows = logs.filter((l) => l.status === "erro" || l.category === "central");
        } else {
          title = "Histórico e Situação das Tabelas Governamentais";
          columns = [
            { key: "nome", label: "Tabela / Informação" },
            { key: "fonte", label: "Fonte Governamental" },
            { key: "versaoAtual", label: "Versão Atual" },
            { key: "quantidadeRegistros", label: "Registros" },
            { key: "situacao", label: "Situação" },
          ];
          rows = tables.rows;
        }

        const meta = buildReportMeta({
          title,
          companyName: cfg.companyName || (cfg.companyId ? `Empresa ${cfg.companyId}` : "Não selecionada"),
          analyst: sess.operatorName,
          version: await getAppVersion(),
        });

        if (format === "xls") {
          const xml = generateExcelXmlReport(meta, columns, rows);
          res.writeHead(200, {
            "content-type": "application/vnd.ms-excel; charset=utf-8",
            "content-disposition": `attachment; filename="wdtech-${type}.xls"`,
            "cache-control": "no-store",
          });
          return res.end(xml);
        }
        if (format === "html") {
          const html = generatePrintableHtmlReport(meta, columns, rows);
          res.writeHead(200, {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store",
          });
          return res.end(html);
        }
        const csv = generateCsvReport(meta, columns, rows);
        res.writeHead(200, {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="wdtech-${type}.csv"`,
          "cache-control": "no-store",
        });
        return res.end(csv);
      }

      // === CENTRAL DE AVISOS (NEREUS SYNC) & SANEAMENTO EAN / DIVERGÊNCIAS ===
      if (pathname === "/api/central-avisos" && method === "GET") {
        const params = await resolveSavedAnsgParams(dataDir);
        const aba = url.searchParams.get("aba") || "abertos";
        const q = url.searchParams.get("q") || "";
        const data = await getCentralAvisos(params, { aba, q });
        return sendJson(res, 200, data);
      }

      const avisoStatusMatch = pathname.match(/^\/api\/central-avisos\/([^/]+)\/status$/);
      if (avisoStatusMatch && method === "POST") {
        const sess = await resolveRequestSession(req);
        if (!sess.permissions?.executeUpdate && sess.role !== "administrador") {
          return sendJson(res, 403, { error: "Seu perfil não possui permissão para alterar o status de avisos." });
        }
        const params = await resolveSavedAnsgParams(dataDir);
        const body = await readJsonBody(req);
        const avisoId = decodeURIComponent(avisoStatusMatch[1]);
        const result = await updateAvisoStatus(params, { id: avisoId, situacao: body.situacao, obs: body.obs ?? null });
        await appendAuditLog(
          { level: "info", category: "central-avisos", action: "STATUS_AVISO", status: "ok", message: `${avisoId} -> ${body.situacao} (${sess.operatorName})` },
          dataDir,
        );
        return sendJson(res, 200, result);
      }

      const avisoReverterMatch = pathname.match(/^\/api\/central-avisos\/([^/]+)\/reverter$/);
      if (avisoReverterMatch && method === "POST") {
        const sess = await resolveRequestSession(req);
        const body = await readJsonBody(req);
        const dryRun = body.dryRun !== false;
        if (!dryRun && !sess.permissions?.executeUpdate && sess.role !== "administrador") {
          return sendJson(res, 403, { error: "Seu perfil não possui permissão para reverter versões no banco ANSG." });
        }
        const params = await resolveSavedAnsgParams(dataDir);
        const avisoId = decodeURIComponent(avisoReverterMatch[1]);
        const result = await revertAvisoVersion(params, { id: avisoId, dryRun });
        if (!dryRun) {
          await appendAuditLog(
            { level: "info", category: "central-avisos", action: "REVERTER_AVISO", status: "ok", message: `${result.mensagem} (${sess.operatorName})` },
            dataDir,
          );
        }
        return sendJson(res, 200, result);
      }

      if (pathname === "/api/saneamento/auditoria" && method === "GET") {
        const params = await resolveSavedAnsgParams(dataDir);
        const motivo = url.searchParams.get("motivo") || "";
        const q = url.searchParams.get("q") || "";
        const data = await getSaneamentoAuditoria(params, { motivo, q });
        return sendJson(res, 200, data);
      }

      if (pathname === "/api/saneamento/ean/corrigir" && method === "POST") {
        const sess = await resolveRequestSession(req);
        const body = await readJsonBody(req);
        const dryRun = body.dryRun !== false;
        if (!dryRun && !sess.permissions?.executeUpdate && sess.role !== "administrador") {
          return sendJson(res, 403, { error: "Seu perfil não possui permissão para alterar EANs no banco ANSG." });
        }
        const params = await resolveSavedAnsgParams(dataDir);
        const result = await applyEanSanitization(params, { ...body, dryRun });
        if (!dryRun) {
          await appendAuditLog(
            { level: "info", category: "saneamento-ean", action: String(body.acao || "EAN"), status: "ok", message: `${result.mensagem} (${sess.operatorName})` },
            dataDir,
          );
        }
        return sendJson(res, 200, result);
      }

      if (pathname === "/api/saneamento/divergencias/corrigir" && method === "POST") {
        const sess = await resolveRequestSession(req);
        const body = await readJsonBody(req);
        const dryRun = body.dryRun !== false;
        if (!dryRun && !sess.permissions?.executeUpdate && sess.role !== "administrador") {
          return sendJson(res, 403, { error: "Seu perfil não possui permissão para aplicar correções fiscais no ANSG." });
        }
        const params = await resolveSavedAnsgParams(dataDir);
        const result = await applyDivergenciasFix(params, { ...body, dryRun });
        if (!dryRun) {
          await appendAuditLog(
            { level: "info", category: "saneamento-fiscal", action: String(body.acao || "DIVERGENCIA"), status: "ok", message: `${result.mensagem} (${sess.operatorName})` },
            dataDir,
          );
        }
        return sendJson(res, 200, result);
      }

      if (pathname.startsWith("/api/")) {
        return sendJson(res, 404, { error: "Endpoint não encontrado." });
      }

      // === STATIC SPA SERVING ===
      const relPath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
      const safePath = normalize(join(staticDir, relPath));
      if (!safePath.startsWith(staticDir)) {
        return sendJson(res, 403, { error: "Acesso negado." });
      }
      let targetPath = safePath;
      try {
        const info = await stat(targetPath);
        if (!info.isFile()) targetPath = join(staticDir, "index.html");
      } catch {
        targetPath = join(staticDir, "index.html");
      }
      const content = await readFile(targetPath);
      const ext = extname(targetPath).toLowerCase();
      res.writeHead(200, {
        "content-type": MIME_TYPES[ext] || "application/octet-stream",
        "cache-control":
          ext === ".html" ||
          pathname.startsWith("/branding/") ||
          pathname === "/favicon.ico" ||
          pathname === "/wdtech-logo.png" ||
          pathname === "/manifest.webmanifest" ||
          pathname === "/sw.js"
            ? "no-store"
            : "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
      });
      res.end(content);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Erro interno no servidor local.";
      await appendAuditLog({
        level: "error",
        category: "api",
        action: `${method} ${pathname}`,
        status: "erro",
        message,
      }, dataDir);
      return sendJson(res, 500, { error: message });
    }
  });

  server.tunnelManager = tunnelManager;
  return server;
}

// Start server when run directly
const isDirect = process.argv[1] && normalize(fileURLToPath(import.meta.url)) === normalize(process.argv[1]);
if (isDirect) {
  const port = Number(process.env.WDTECH_FISCAL_PORT) || 3170;
  const remoteCfg = await loadRemoteAccessConfig();
  const host = remoteCfg.lanAccessEnabled ? "0.0.0.0" : "127.0.0.1";
  const server = createFiscalServer({ port });
  const stopScheduler = startBackgroundScheduler();
  server.listen(port, host, async () => {
    const net = getLocalNetworkUrls(port);
    console.log(`WDTECH Fiscal Manager ativo em ${net.localhostUrl}${net.primaryLanUrl ? ` e ${net.primaryLanUrl}` : ""}`);
    if (remoteCfg.externalTunnelEnabled) {
      const extAllowed = await canAllowExternalAccess();
      if (extAllowed.allowed) {
        try {
          const st = await server.tunnelManager.start();
          if (st.publicUrl) console.log(`Túnel HTTPS externo ativo em ${st.publicUrl}`);
        } catch {
          // segue disponível localmente
        }
      } else {
        console.log(`Túnel HTTPS externo bloqueado por segurança: ${extAllowed.reason}`);
      }
    }
  });
  const shutdown = () => {
    stopScheduler();
    server.tunnelManager?.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  server.requestExit = shutdown;
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
