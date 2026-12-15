import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getDataDir } from "./store.mjs";
import { normalizePositiveBigIntId } from "./ids.mjs";

export const PROPOSAL_STATES = [
  "em_analise",
  "aguardando_informacoes",
  "aguardando_revisao",
  "aguardando_aprovacao",
  "aprovada",
  "rejeitada",
  "programada_vigencia_futura",
  "em_execucao",
  "aplicada",
  "parcialmente_aplicada",
  "bloqueada",
  "falha",
  "revertida",
];

// Lista de autorização estrita de campos fiscais permitidos para proposta
export const ALLOWED_FISCAL_FIELDS = new Set([
  "ncm",
  "cest",
  "cstIbsCbs",
  "cClassTrib",
  "cstIcms",
  "csosn",
  "origem",
]);

function computeProposalHash(proposal) {
  const canonical = JSON.stringify({
    companyId: proposal.companyId,
    productId: proposal.productId,
    effectiveDate: proposal.effectiveDate,
    ruleVersion: proposal.ruleVersion,
    ...(proposal.authorizedGradeScope ? { authorizedGradeScope: proposal.authorizedGradeScope } : {}),
    ...(proposal.authorizedProductScope ? { authorizedProductScope: proposal.authorizedProductScope } : {}),
    ...(proposal.allowCreateMissingNcm ? { allowCreateMissingNcm: true } : {}),
    changes: proposal.changes.map((c) => ({
      field: c.field,
      beforeValue: c.beforeValue,
      afterValue: c.afterValue,
    })),
  });
  return createHash("sha256").update(Buffer.from(canonical, "utf8")).digest("hex");
}

export function validateFieldDependencies(changes) {
  if (!Array.isArray(changes) || changes.length === 0) {
    throw new Error("Selecione ao menos um campo fiscal divergente para compor a proposta.");
  }
  const byField = new Map();
  for (const c of changes) {
    if (!ALLOWED_FISCAL_FIELDS.has(c.field)) {
      throw new Error(`Campo "${c.field}" não está na lista de autorização fiscal.`);
    }
    byField.set(c.field, c);
  }

  // Dependência obrigatória: CST IBS/CBS e cClassTrib devem ser coerentes juntos
  const hasCst = byField.has("cstIbsCbs");
  const hasClass = byField.has("cClassTrib");
  if (hasCst !== hasClass) {
    throw new Error("Dependência tributária obrigatória: CST IBS/CBS e cClassTrib devem ser corrigidos em conjunto.");
  }
  if (hasCst && hasClass) {
    const cst = String(byField.get("cstIbsCbs").afterValue || "").trim();
    const ct = String(byField.get("cClassTrib").afterValue || "").trim();
    if (!/^\d{3}$/.test(cst) || !/^\d{6}$/.test(ct) || !ct.startsWith(cst)) {
      throw new Error(`Combinação incompatível bloqueada: CST ${cst} e cClassTrib ${ct} não possuem prefixo compatível.`);
    }
  }

  if (byField.has("ncm")) {
    const ncm = String(byField.get("ncm").afterValue || "").replace(/\D/g, "");
    if (!/^\d{8}$/.test(ncm)) {
      throw new Error("NCM proposto deve conter exatamente 8 dígitos.");
    }
  }
  if (byField.has("cest")) {
    const cest = String(byField.get("cest").afterValue || "").replace(/\D/g, "");
    if (cest && !/^\d{7}$/.test(cest)) {
      throw new Error("CEST proposto deve conter exatamente 7 dígitos.");
    }
  }
}

async function readCompanyProposals(companyId, dataDir) {
  const safeCompany = String(companyId || "default").replace(/[^a-zA-Z0-9_-]/g, "_");
  const filePath = join(dataDir, "proposals", `company-${safeCompany}.json`);
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeCompanyProposals(companyId, list, dataDir) {
  const dir = join(dataDir, "proposals");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const safeCompany = String(companyId || "default").replace(/[^a-zA-Z0-9_-]/g, "_");
  const filePath = join(dir, `company-${safeCompany}.json`);
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(list, null, 2), { flag: "wx", mode: 0o600, encoding: "utf8" });
    await rename(tmp, filePath);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}

export async function createProposal(input, dataDir = getDataDir()) {
  const companyId = normalizePositiveBigIntId(input.companyId, "Identificador da empresa");
  const productId = normalizePositiveBigIntId(input.productId, "Identificador do produto");

  validateFieldDependencies(input.changes);

  const today = new Date().toISOString().slice(0, 10);
  const effectiveDate =
    typeof input.effectiveDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.effectiveDate)
      ? input.effectiveDate
      : today;

  const isFuture = effectiveDate > today;
  const blockedByConflict = Boolean(input.conflictingRules || input.multipleMatches);
  const initialState = blockedByConflict
    ? "bloqueada"
    : isFuture
      ? "programada_vigencia_futura"
      : "aguardando_aprovacao";

  const proposal = {
    id: randomUUID(),
    companyId,
    productId,
    productDescription: String(input.productDescription || "").trim(),
    ean: String(input.ean || "").trim(),
    changes: input.changes.map((c) => ({
      field: String(c.field),
      table: String(c.table || "public.eq_prod"),
      beforeValue: c.beforeValue ?? "",
      afterValue: c.afterValue ?? "",
    })),
    sharedGroupImpact: Array.isArray(input.sharedGroupImpact) ? input.sharedGroupImpact : [],
    ...(typeof input.authorizedGradeScope === "string" && /^[a-f0-9]{64}$/.test(input.authorizedGradeScope) ? { authorizedGradeScope: input.authorizedGradeScope } : {}),
    ...(typeof input.authorizedProductScope === "string" && /^[a-f0-9]{64}$/.test(input.authorizedProductScope) ? { authorizedProductScope: input.authorizedProductScope } : {}),
    ...(input.allowCreateMissingNcm === true ? { allowCreateMissingNcm: true } : {}),
    legalBasis: String(input.legalBasis || "LC 214/2025 · Tabela NCM Oficial Classif").trim(),
    source: String(input.source || "Base oficial local WDTECH Fiscal").trim(),
    ruleVersion: String(input.ruleVersion || "v1.0.0").trim(),
    effectiveDate,
    status: initialState,
    createdBy: String(input.actor || process.env.USERNAME || "local"),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    approval: null,
    rejectionReason: null,
    executionId: null,
    history: [
      {
        at: new Date().toISOString(),
        actor: String(input.actor || process.env.USERNAME || "local"),
        action: "criada",
        status: initialState,
        note: blockedByConflict
          ? "Proposta bloqueada automaticamente por conflito ou múltiplos enquadramentos."
          : isFuture
            ? `Programada para vigência futura (${effectiveDate}). Não será aplicada antecipadamente.`
            : "Proposta gerada e encaminhada para fila de aprovação.",
      },
    ],
  };

  proposal.proposalHash = computeProposalHash(proposal);

  const list = await readCompanyProposals(companyId, dataDir);
  list.unshift(proposal);
  await writeCompanyProposals(companyId, list, dataDir);
  return proposal;
}

export async function listProposals(companyId, { status } = {}, dataDir = getDataDir()) {
  const list = await readCompanyProposals(companyId, dataDir);
  const counts = {};
  for (const st of PROPOSAL_STATES) counts[st] = 0;
  for (const p of list) {
    counts[p.status] = (counts[p.status] || 0) + 1;
  }
  const items = status && status !== "todos" ? list.filter((p) => p.status === status) : list;
  return { total: list.length, counts, items };
}

export async function getProposalById(companyId, proposalId, dataDir = getDataDir()) {
  const list = await readCompanyProposals(companyId, dataDir);
  return list.find((p) => p.id === proposalId) ?? null;
}

export async function approveProposal(companyId, proposalId, { actor, role, isAiProcess = false }, dataDir = getDataDir()) {
  if (isAiProcess || String(actor || "").toUpperCase() === "IA") {
    throw new Error("Segregação de funções: processos automatizados de IA não podem aprovar propostas fiscais.");
  }
  if (role !== "administrador" && role !== "aprovador_fiscal") {
    throw new Error("Permissão negada: apenas perfis 'aprovador_fiscal' ou 'administrador' podem aprovar propostas fiscais.");
  }
  const list = await readCompanyProposals(companyId, dataDir);
  const idx = list.findIndex((p) => p.id === proposalId);
  if (idx === -1) throw new Error("Proposta não encontrada para esta empresa.");

  const proposal = list[idx];
  normalizePositiveBigIntId(proposal.companyId ?? companyId, "Identificador da empresa da proposta");
  normalizePositiveBigIntId(proposal.productId, "Identificador do produto da proposta");
  if (proposal.status === "bloqueada") {
    throw new Error("Proposta bloqueada por conflito ou ambiguidade não pode ser aprovada diretamente.");
  }
  if (proposal.status === "aplicada" || proposal.status === "revertida") {
    throw new Error(`Proposta já se encontra no estado "${proposal.status}".`);
  }

  const expectedHash = computeProposalHash(proposal);
  if (expectedHash !== proposal.proposalHash) {
    throw new Error("A proposta foi modificada após sua geração; gere uma nova proposta antes de aprovar.");
  }

  const approvalId = randomUUID();
  const now = new Date().toISOString();
  proposal.status = "aprovada";
  proposal.updatedAt = now;
  proposal.approval = {
    approvalId,
    approvedBy: String(actor || "administrador"),
    approvedAt: now,
    boundProposalHash: expectedHash,
    boundRuleVersion: proposal.ruleVersion,
  };
  proposal.history.push({
    at: now,
    actor: String(actor || "administrador"),
    action: "aprovada",
    status: "aprovada",
    note: `Aprovação ${approvalId.slice(0, 8)} vinculada ao hash ${expectedHash.slice(0, 12)}…`,
  });

  list[idx] = proposal;
  await writeCompanyProposals(companyId, list, dataDir);
  return proposal;
}

export async function rejectProposal(companyId, proposalId, { actor, reason }, dataDir = getDataDir()) {
  const list = await readCompanyProposals(companyId, dataDir);
  const idx = list.findIndex((p) => p.id === proposalId);
  if (idx === -1) throw new Error("Proposta não encontrada para esta empresa.");

  const proposal = list[idx];
  const now = new Date().toISOString();
  proposal.status = "rejeitada";
  proposal.rejectionReason = String(reason || "Rejeitada pelo revisor fiscal.").trim();
  proposal.updatedAt = now;
  proposal.history.push({
    at: now,
    actor: String(actor || "revisor"),
    action: "rejeitada",
    status: "rejeitada",
    note: proposal.rejectionReason,
  });

  list[idx] = proposal;
  await writeCompanyProposals(companyId, list, dataDir);
  return proposal;
}

export async function updateProposalStatus(companyId, proposalId, nextStatus, { actor, note, executionId } = {}, dataDir = getDataDir()) {
  if (!PROPOSAL_STATES.includes(nextStatus)) throw new Error(`Estado de proposta inválido: ${nextStatus}`);
  const list = await readCompanyProposals(companyId, dataDir);
  const idx = list.findIndex((p) => p.id === proposalId);
  if (idx === -1) throw new Error("Proposta não encontrada.");

  const proposal = list[idx];
  const now = new Date().toISOString();
  proposal.status = nextStatus;
  proposal.updatedAt = now;
  if (executionId) proposal.executionId = executionId;
  proposal.history.push({
    at: now,
    actor: String(actor || "sistema"),
    action: nextStatus,
    status: nextStatus,
    note: String(note || ""),
  });

  list[idx] = proposal;
  await writeCompanyProposals(companyId, list, dataDir);
  return proposal;
}

export { computeProposalHash };
