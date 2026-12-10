import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getDataDir } from "./store.mjs";

export const NOTIFICATION_TYPES = [
  "nova_normativa",
  "nova_tabela_disponivel",
  "alteracao_ncm",
  "alteracao_cest",
  "alteracao_cst",
  "alteracao_cclasstrib",
  "alteracao_aliquota_ibscbs",
  "alteracao_beneficio",
  "vigencia_futura_proxima",
  "produtos_afetados",
  "fonte_indisponivel",
  "base_desatualizada",
  "revisao_fiscal_pendente",
];

async function readList(dataDir) {
  try {
    const raw = await readFile(join(dataDir, "notifications.json"), "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeList(list, dataDir) {
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const filePath = join(dataDir, "notifications.json");
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(list.slice(0, 500), null, 2), { flag: "wx", mode: 0o600, encoding: "utf8" });
    await rename(tmp, filePath);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}

export async function createNotification(input, dataDir = getDataDir()) {
  const list = await readList(dataDir);
  const dedupeKey = input.dedupeKey ? String(input.dedupeKey) : null;
  if (dedupeKey && list.some((n) => n.dedupeKey === dedupeKey && !n.read)) {
    return { created: false, duplicate: true };
  }
  const item = {
    id: randomUUID(),
    type: NOTIFICATION_TYPES.includes(input.type) ? input.type : "revisao_fiscal_pendente",
    title: String(input.title || "Notificação Fiscal").slice(0, 200),
    message: String(input.message || "").slice(0, 600),
    priority: ["alta", "media", "baixa"].includes(input.priority) ? input.priority : "media",
    tributo: String(input.tributo || "Geral").slice(0, 40),
    companyId: input.companyId ? String(input.companyId) : "global",
    dedupeKey,
    read: false,
    createdAt: new Date().toISOString(),
  };
  list.unshift(item);
  await writeList(list, dataDir);
  return { created: true, duplicate: false, notification: item };
}

export async function listNotifications({ companyId, tributo, priority, unreadOnly } = {}, dataDir = getDataDir()) {
  const list = await readList(dataDir);
  const filtered = list.filter((n) => {
    if (companyId && n.companyId !== "global" && n.companyId !== String(companyId)) return false;
    if (tributo && n.tributo.toLowerCase() !== String(tributo).toLowerCase()) return false;
    if (priority && n.priority !== priority) return false;
    if (unreadOnly && n.read) return false;
    return true;
  });
  return {
    total: filtered.length,
    unreadCount: filtered.filter((n) => !n.read).length,
    items: filtered,
  };
}

export async function markNotificationRead(id, dataDir = getDataDir()) {
  const list = await readList(dataDir);
  let changed = false;
  for (const n of list) {
    if (id === "ALL" || n.id === id) {
      if (!n.read) {
        n.read = true;
        changed = true;
      }
    }
  }
  if (changed) await writeList(list, dataDir);
  return { ok: true, changed };
}
