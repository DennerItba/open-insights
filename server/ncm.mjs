import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { NCM_MAX_BYTES, NCM_OFFICIAL_URL, parseNcmCatalog, searchNcm } from "../src/services/fiscal-reference.ts";
import { auditProducts } from "../src/services/fiscal-local-core.js";
import { getDataDir } from "./store.mjs";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const decodeJson = (bytes) => JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));

let cachedCatalog = null;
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

async function fetchOfficialNcm(fetchImpl = fetch) {
  const allowedOrigin = new URL(NCM_OFFICIAL_URL).origin;
  const allowedPrefix = "/classif/api/publico/nomenclatura/";
  let currentUrl = NCM_OFFICIAL_URL;
  for (let hops = 0; hops <= 2; hops++) {
    const res = await fetchImpl(currentUrl, {
      redirect: "manual",
      signal: AbortSignal.timeout(45_000),
      headers: { accept: "application/json", "user-agent": "WDTECH-Fiscal-Manager/1.0" },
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
    const catalog = parseNcmCatalog(decodeJson(bytes));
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
    cachedSha = sha256;
    return {
      snapshot,
      published: catalog.published,
      act: catalog.act,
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
  if (cachedCatalog && cachedSha === snapshot.sha256 && cachedCatalog.entries.length === snapshot.count) {
    return { snapshot, catalog: cachedCatalog };
  }
  const bytes = await readBounded(join(versionsDir, `${snapshot.sha256}.json`), NCM_MAX_BYTES);
  if (digest(bytes) !== snapshot.sha256) throw new Error("Hash da versão local NCM diverge.");
  const catalog = parseNcmCatalog(decodeJson(bytes));
  if (catalog.entries.length < 1000 || catalog.entries.length !== snapshot.count) {
    throw new Error("Quantidade de códigos NCM diverge do manifesto.");
  }
  cachedCatalog = catalog;
  cachedSha = snapshot.sha256;
  return { snapshot, catalog };
}

export async function getNcmStatus(dataDir = getDataDir()) {
  try {
    const { snapshot, catalog } = await loadLocalNcm(dataDir);
    return {
      available: true,
      ...snapshot,
      published: catalog.published,
      act: catalog.act,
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

export async function searchLocalNcm(query, limit = 50, dataDir = getDataDir()) {
  const { snapshot, catalog } = await loadLocalNcm(dataDir);
  const results = searchNcm(catalog, query, Math.min(Math.max(Number(limit) || 50, 1), 100));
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
