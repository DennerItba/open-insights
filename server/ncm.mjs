import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { NCM_MAX_BYTES, NCM_OFFICIAL_URL, parseNcmCatalog, searchNcm } from "../src/services/fiscal-reference.ts";
import { auditProducts } from "../src/services/fiscal-local-core.js";
import { getDataDir } from "./store.mjs";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const decodeJson = (bytes) => JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));

let cachedCatalog = null;
let cachedHierarchy = null;
let cachedSha = null;

async function readBounded(filePath, limit) {
  const info = await stat(filePath);
  if (!info.isFile() || info.size > limit) throw new Error("Arquivo inválido ou superior ao limite.");
  const bytes = await readFile(filePath);
  if (bytes.length > limit) throw new Error("Arquivo superior ao limite.");
  return bytes;
}

async function atomicWrite(filePath, bytes) {
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, bytes, { flag: "wx", mode: 0o600 });
    await rename(tmp, filePath);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}

function buildHierarchyMap(rawJson) {
  const nodes = new Map();
  const list = Array.isArray(rawJson?.Nomenclaturas) ? rawJson.Nomenclaturas : [];
  for (const row of list) {
    if (!row || typeof row !== "object") continue;
    const formatted = typeof row.Codigo === "string" ? row.Codigo.trim() : "";
    const digits = formatted.replace(/\./g, "");
    if (!/^[0-9]{2,8}$/.test(digits)) continue;
    const level =
      digits.length === 2 ? "capitulo" :
      digits.length === 4 ? "posicao" :
      digits.length === 5 || digits.length === 6 ? "subposicao" :
      digits.length === 8 ? "item" : "outro";
    nodes.set(digits, {
      code: digits,
      formatted,
      level,
      description: String(row.Descricao || "").trim(),
      validFrom: String(row.Data_Inicio || "").trim(),
      validTo: String(row.Data_Fim || "").trim(),
      act: [row.Tipo_Ato_Ini, row.Numero_Ato_Ini, row.Ano_Ato_Ini]
        .map((v) => (typeof v === "string" ? v.trim() : ""))
        .filter(Boolean)
        .join(" "),
    });
  }
  return nodes;
}

async function fetchOfficialNcm(fetchImpl = fetch) {
  const allowedOrigin = new URL(NCM_OFFICIAL_URL).origin;
  const allowedPrefix = "/classif/api/publico/nomenclatura/";
  let currentUrl = NCM_OFFICIAL_URL;
  for (let hops = 0; hops <= 2; hops++) {
    const res = await fetchImpl(currentUrl, {
      redirect: "manual",
      signal: AbortSignal.timeout(45_000),
      headers: { accept: "application/json", "user-agent": "WDTECH-Fiscal-Manager/1.1" },
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location || hops === 2) throw new Error("Redirecionamento oficial inválido.");
      const next = new URL(location, currentUrl);
      if (next.protocol !== "https:" || next.origin !== allowedOrigin || !next.pathname.startsWith(allowedPrefix)) {
        throw new Error("Redirecionamento fora da origem oficial bloqueado.");
      }
      currentUrl = next.href;
      continue;
    }
    return res;
  }
  throw new Error("Limite de redirecionamentos excedido.");
}

export async function syncOfficialNcm(dataDir = getDataDir(), fetchImpl = fetch) {
  const versionsDir = join(dataDir, "ncm");
  const pointerPath = join(dataDir, "ncm-current.json");
  await mkdir(versionsDir, { recursive: true, mode: 0o700 });
  const lockPath = join(dataDir, "ncm-sync.lock");
  let lock;
  try {
    lock = await open(lockPath, "wx", 0o600);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "EEXIST") {
      throw new Error("Sincronização já está em andamento. Aguarde a conclusão.");
    }
    throw error;
  }
  try {
    const res = await fetchOfficialNcm(fetchImpl);
    if (!res.ok || !res.body) throw new Error(`Fonte oficial indisponível: HTTP ${res.status}`);
    const contentType = res.headers.get("content-type") || "";
    if (!/^(application\/(json|octet-stream)|text\/plain)(?:;|$)/i.test(contentType)) {
      throw new Error("Formato HTTP inesperado na resposta oficial.");
    }
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > NCM_MAX_BYTES) throw new Error("Tabela oficial acima do limite de 16 MiB.");
        chunks.push(Buffer.from(value));
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    const bytes = Buffer.concat(chunks);
    const rawJson = decodeJson(bytes);
    const catalog = parseNcmCatalog(rawJson);
    if (catalog.entries.length < 1000) {
      throw new Error("Tabela nacional incompleta ou formato alterado.");
    }
    const sha256 = digest(bytes);
    const filePath = join(versionsDir, `${sha256}.json`);
    try {
      const existing = await readBounded(filePath, NCM_MAX_BYTES);
      if (digest(existing) !== sha256) throw new Error("Versão local corrompida.");
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error && error.code === "ENOENT")) throw error;
      await atomicWrite(filePath, bytes);
    }
    const snapshot = {
      schemaVersion: 1,
      sha256,
      source: NCM_OFFICIAL_URL,
      checkedAt: new Date().toISOString(),
      count: catalog.entries.length,
    };
    await atomicWrite(pointerPath, JSON.stringify(snapshot, null, 2));
    cachedCatalog = catalog;
    cachedHierarchy = buildHierarchyMap(rawJson);
    cachedSha = sha256;
    return {
      snapshot,
      published: catalog.published,
      act: catalog.act,
      hierarchyNodes: cachedHierarchy.size,
    };
  } finally {
    await lock.close();
    await rm(lockPath, { force: true }).catch(() => {});
  }
}

export async function loadLocalNcm(dataDir = getDataDir()) {
  const pointerPath = join(dataDir, "ncm-current.json");
  const versionsDir = join(dataDir, "ncm");
  const snapshot = decodeJson(await readBounded(pointerPath, 8192));
  if (
    snapshot.schemaVersion !== 1 ||
    snapshot.source !== NCM_OFFICIAL_URL ||
    !/^[a-f0-9]{64}$/.test(snapshot.sha256) ||
    !Number.isFinite(Date.parse(snapshot.checkedAt))
  ) {
    throw new Error("Manifesto local NCM inválido.");
  }
  if (cachedCatalog && cachedHierarchy && cachedSha === snapshot.sha256 && cachedCatalog.entries.length === snapshot.count) {
    return { snapshot, catalog: cachedCatalog, hierarchy: cachedHierarchy };
  }
  const bytes = await readBounded(join(versionsDir, `${snapshot.sha256}.json`), NCM_MAX_BYTES);
  if (digest(bytes) !== snapshot.sha256) throw new Error("Hash da versão local NCM diverge.");
  const rawJson = decodeJson(bytes);
  const catalog = parseNcmCatalog(rawJson);
  if (catalog.entries.length < 1000 || catalog.entries.length !== snapshot.count) {
    throw new Error("Quantidade de códigos NCM diverge do manifesto.");
  }
  cachedCatalog = catalog;
  cachedHierarchy = buildHierarchyMap(rawJson);
  cachedSha = snapshot.sha256;
  return { snapshot, catalog, hierarchy: cachedHierarchy };
}

export async function getNcmStatus(dataDir = getDataDir()) {
  try {
    const { snapshot, catalog, hierarchy } = await loadLocalNcm(dataDir);
    return {
      available: true,
      ...snapshot,
      published: catalog.published,
      act: catalog.act,
      hierarchyNodes: hierarchy.size,
      ageHours: Math.max(0, (Date.now() - Date.parse(snapshot.checkedAt)) / 3_600_000),
    };
  } catch (error) {
    return {
      available: false,
      source: NCM_OFFICIAL_URL,
      error: error instanceof Error ? error.message : "Base NCM local não carregada.",
    };
  }
}

export async function getNcmHierarchy(code, dataDir = getDataDir()) {
  const digits = String(code || "").replace(/\D/g, "");
  if (digits.length < 2 || digits.length > 8) {
    return { code: digits, levels: [] };
  }
  const { hierarchy } = await loadLocalNcm(dataDir);
  const prefixes = [
    digits.slice(0, 2),
    digits.length >= 4 ? digits.slice(0, 4) : null,
    digits.length >= 5 ? digits.slice(0, 5) : null,
    digits.length >= 6 ? digits.slice(0, 6) : null,
    digits.length === 8 ? digits : null,
  ].filter(Boolean);
  const levels = [];
  for (const p of prefixes) {
    const node = hierarchy.get(p);
    if (node) levels.push(node);
  }
  return { code: digits, levels };
}

export async function listNcmVersions(dataDir = getDataDir()) {
  const versionsDir = join(dataDir, "ncm");
  let currentSha = null;
  try {
    const { snapshot } = await loadLocalNcm(dataDir);
    currentSha = snapshot.sha256;
  } catch {
    // ignore if none
  }
  try {
    const files = await readdir(versionsDir);
    const items = [];
    for (const file of files) {
      if (!/^[a-f0-9]{64}\.json$/.test(file)) continue;
      const sha256 = file.slice(0, 64);
      const fullPath = join(versionsDir, file);
      try {
        const info = await stat(fullPath);
        const rawJson = decodeJson(await readBounded(fullPath, NCM_MAX_BYTES));
        const catalog = parseNcmCatalog(rawJson);
        items.push({
          sha256,
          active: sha256 === currentSha,
          published: catalog.published,
          act: catalog.act,
          count: catalog.entries.length,
          sizeBytes: info.size,
          savedAt: info.mtime.toISOString(),
        });
      } catch {
        // skip corrupted file
      }
    }
    return items.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    return [];
  }
}

export async function diffNcmVersions(shaA, shaB, dataDir = getDataDir()) {
  if (!/^[a-f0-9]{64}$/.test(shaA) || !/^[a-f0-9]{64}$/.test(shaB)) {
    throw new Error("Hashes SHA-256 inválidos para comparação.");
  }
  const versionsDir = join(dataDir, "ncm");
  const catA = parseNcmCatalog(decodeJson(await readBounded(join(versionsDir, `${shaA}.json`), NCM_MAX_BYTES)));
  const catB = parseNcmCatalog(decodeJson(await readBounded(join(versionsDir, `${shaB}.json`), NCM_MAX_BYTES)));
  const mapA = new Map(catA.entries.map((e) => [e.code, e]));
  const mapB = new Map(catB.entries.map((e) => [e.code, e]));

  const added = [];
  const removed = [];
  const changed = [];

  for (const [code, b] of mapB) {
    const a = mapA.get(code);
    if (!a) {
      added.push(b);
    } else if (a.description !== b.description || a.validFrom !== b.validFrom || a.validTo !== b.validTo) {
      changed.push({ code, before: a, after: b });
    }
  }
  for (const [code, a] of mapA) {
    if (!mapB.has(code)) removed.push(a);
  }

  return {
    base: { sha256: shaA, published: catA.published, act: catA.act, count: catA.entries.length },
    target: { sha256: shaB, published: catB.published, act: catB.act, count: catB.entries.length },
    summary: { added: added.length, removed: removed.length, changed: changed.length },
    notice: "A ausência de um código no arquivo vigente não comprova automaticamente sua revogação; verifique o ato legal.",
    added: added.slice(0, 100),
    removed: removed.slice(0, 100),
    changed: changed.slice(0, 100),
  };
}

export async function searchLocalNcm(query, limit = 50, dataDir = getDataDir()) {
  const { snapshot, catalog, hierarchy } = await loadLocalNcm(dataDir);
  const results = searchNcm(catalog, query, Math.min(Math.max(Number(limit) || 50, 1), 100)).map((entry) => ({
    ...entry,
    chapter: hierarchy.get(entry.code.slice(0, 2))?.description || "",
    position: hierarchy.get(entry.code.slice(0, 4))?.description || "",
  }));
  return {
    snapshot,
    published: catalog.published,
    act: catalog.act,
    results,
  };
}

export async function auditProductsWithLocalNcm(products, dataDir = getDataDir()) {
  const { snapshot, catalog } = await loadLocalNcm(dataDir);
  return auditProducts(catalog, products, snapshot);
}
