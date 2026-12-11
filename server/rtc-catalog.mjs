import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getDataDir } from "./store.mjs";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function atomicWrite(filePath, content) {
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, content, { flag: "wx", mode: 0o600, encoding: "utf8" });
    await rename(tmp, filePath);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}

function normalizeDateIso(value) {
  if (!value) return null;
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return null;
}

export function validateRtcPayload(input) {
  if (!input || typeof input !== "object") {
    throw new Error("Estrutura do catálogo IBS/CBS inválida.");
  }
  const rawCsts = Array.isArray(input.csts) ? input.csts : [];
  const rawClassTribs = Array.isArray(input.classtribs) ? input.classtribs : [];
  if (!rawCsts.length && !rawClassTribs.length) {
    throw new Error("Informe registros de CST IBS/CBS e/ou cClassTrib.");
  }

  const csts = [];
  const seenCst = new Set();
  for (const row of rawCsts) {
    const cst = String(row.cst ?? "").trim();
    if (!/^\d{3}$/.test(cst) || seenCst.has(cst)) continue;
    seenCst.add(cst);
    csts.push({
      cst,
      descricao: String(row.descricao ?? "").trim(),
      indGIbsCbs: Boolean(row.indGIbsCbs ?? row.tributado ?? Number(row.ind_gibscbs) === 1),
      indGIbsCbsMono: Boolean(row.indGIbsCbsMono ?? row.monofasico ?? Number(row.ind_gibscbsmono) === 1),
      indGRed: Boolean(row.indGRed ?? row.reducao ?? Number(row.ind_gred) === 1),
      indGDif: Boolean(row.indGDif ?? row.diferimento ?? Number(row.ind_gdif) === 1),
      indGTransfCred: Boolean(row.indGTransfCred ?? Number(row.ind_gtransfcred) === 1),
      indGCredPres: Boolean(row.indGCredPres ?? Number(row.ind_gcredpres) === 1),
      validFrom: normalizeDateIso(row.validFrom ?? row.dt_ini_vigencia) || "2026-01-01",
      validTo: normalizeDateIso(row.validTo ?? row.dt_fin_vigencia) || "9999-12-31",
    });
  }

  const classtribs = [];
  const seenCt = new Set();
  for (const row of rawClassTribs) {
    const code = String(row.classtrib ?? row.cClassTrib ?? "").trim();
    const cst = String(row.cst ?? code.slice(0, 3)).trim();
    if (!/^\d{6}$/.test(code) || !/^\d{3}$/.test(cst) || seenCt.has(code)) continue;
    seenCt.add(code);
    classtribs.push({
      cst,
      cClassTrib: code,
      nome: String(row.nome ?? row.nome_classtrib ?? "").trim(),
      descricao: String(row.descricao ?? row.descricao_classtrib ?? "").trim(),
      lc214: String(row.lc214 ?? row.lc_214_25 ?? "").trim(),
      tipoAliquota: String(row.tipoAliquota ?? row.tipo_aliquota ?? "").trim(),
      reducaoIbs: row.reducaoIbs != null ? Number(row.reducaoIbs) : row.p_red_ibs != null ? Number(row.p_red_ibs) : null,
      reducaoCbs: row.reducaoCbs != null ? Number(row.reducaoCbs) : row.p_red_cbs != null ? Number(row.p_red_cbs) : null,
      anexo: row.anexo ? String(row.anexo).trim() : null,
      indNfe: row.indNfe !== undefined ? Boolean(row.indNfe) : row.ind_nfe !== undefined ? Number(row.ind_nfe) === 1 : true,
      indNfce: row.indNfce !== undefined ? Boolean(row.indNfce) : row.ind_nfce !== undefined ? Number(row.ind_nfce) === 1 : true,
      validFrom: normalizeDateIso(row.validFrom ?? row.inicioVigencia ?? row.dt_ini_vigencia) || "2026-01-01",
      validTo: normalizeDateIso(row.validTo ?? row.fimVigencia ?? row.dt_fin_vigencia) || "9999-12-31",
    });
  }

  if (!csts.length && !classtribs.length) {
    throw new Error("Nenhum CST (3 dígitos) ou cClassTrib (6 dígitos) válido encontrado.");
  }

  return { csts, classtribs };
}

export async function importRtcCatalog(input, meta = {}, dataDir = getDataDir()) {
  const { csts, classtribs } = validateRtcPayload(input);
  const versionsDir = join(dataDir, "rtc");
  const pointerPath = join(dataDir, "rtc-current.json");
  await mkdir(versionsDir, { recursive: true, mode: 0o700 });

  const catalogBody = {
    schemaVersion: 1,
    source: String(meta.source || "Portal Nacional NF-e / Tabela oficial importada").trim(),
    version: String(meta.version || "IT 2025.002").trim(),
    publishedAt: String(meta.publishedAt || new Date().toISOString().slice(0, 10)).trim(),
    checkedAt: new Date().toISOString(),
    validFrom: String(meta.validFrom || "2026-01-01").trim(),
    validTo: String(meta.validTo || "9999-12-31").trim(),
    validationStatus: "validado_estruturalmente",
    csts,
    classtribs,
  };

  const jsonText = JSON.stringify(catalogBody, null, 2);
  const sha256 = digest(Buffer.from(jsonText, "utf8"));
  const filePath = join(versionsDir, `${sha256}.json`);
  await atomicWrite(filePath, jsonText);

  const snapshot = {
    schemaVersion: 1,
    sha256,
    source: catalogBody.source,
    version: catalogBody.version,
    publishedAt: catalogBody.publishedAt,
    checkedAt: catalogBody.checkedAt,
    validFrom: catalogBody.validFrom,
    validTo: catalogBody.validTo,
    cstCount: csts.length,
    cClassTribCount: classtribs.length,
    totalCount: csts.length + classtribs.length,
    validationStatus: catalogBody.validationStatus,
  };

  await atomicWrite(pointerPath, JSON.stringify(snapshot, null, 2));
  return { snapshot, catalog: catalogBody };
}

export async function loadLocalRtcCatalog(dataDir = getDataDir()) {
  const pointerPath = join(dataDir, "rtc-current.json");
  const versionsDir = join(dataDir, "rtc");
  const snapshotRaw = await readFile(pointerPath, "utf8");
  const snapshot = JSON.parse(snapshotRaw);
  if (!snapshot || !/^[a-f0-9]{64}$/.test(snapshot.sha256)) {
    throw new Error("Manifesto local IBS/CBS inválido.");
  }
  const fileBytes = await readFile(join(versionsDir, `${snapshot.sha256}.json`));
  if (digest(fileBytes) !== snapshot.sha256) {
    throw new Error("Hash SHA-256 do catálogo local IBS/CBS diverge.");
  }
  const catalog = JSON.parse(fileBytes.toString("utf8"));
  return { snapshot, catalog };
}

export async function getRtcCatalogStatus(dataDir = getDataDir()) {
  try {
    const { snapshot } = await loadLocalRtcCatalog(dataDir);
    return { available: true, ...snapshot };
  } catch {
    return {
      available: false,
      cstCount: 0,
      cClassTribCount: 0,
      totalCount: 0,
      message: "Nenhum catálogo local CST/cClassTrib importado. Importe a tabela oficial do Portal NF-e ou sincronize em leitura a partir do ANSG.",
    };
  }
}

export async function listRtcVersions(dataDir = getDataDir()) {
  const versionsDir = join(dataDir, "rtc");
  let activeSha = null;
  try {
    const { snapshot } = await loadLocalRtcCatalog(dataDir);
    activeSha = snapshot.sha256;
  } catch {
    // none
  }
  try {
    const files = await readdir(versionsDir);
    const list = [];
    for (const f of files) {
      if (!/^[a-f0-9]{64}\.json$/.test(f)) continue;
      const sha256 = f.slice(0, 64);
      const info = await stat(join(versionsDir, f));
      const parsed = JSON.parse(await readFile(join(versionsDir, f), "utf8"));
      list.push({
        sha256,
        active: sha256 === activeSha,
        source: parsed.source,
        version: parsed.version,
        publishedAt: parsed.publishedAt,
        checkedAt: parsed.checkedAt,
        cstCount: parsed.csts?.length ?? 0,
        cClassTribCount: parsed.classtribs?.length ?? 0,
        sizeBytes: info.size,
      });
    }
    return list.sort((a, b) => String(b.checkedAt).localeCompare(String(a.checkedAt)));
  } catch {
    return [];
  }
}

export function validateCstAndClassTrib(catalog, cst, cClassTrib, referenceDate = new Date().toISOString().slice(0, 10), documentType = "NFE") {
  const c = String(cst || "").trim();
  const ct = String(cClassTrib || "").trim();
  const issues = [];

  if (!c && !ct) {
    return { valid: false, status: "ausente", issues: ["CST IBS/CBS e cClassTrib não informados."], cstEntry: null, classTribEntry: null };
  }
  if (!/^\d{3}$/.test(c)) {
    issues.push(`CST IBS/CBS inválido ("${c}"); esperado 3 dígitos.`);
  }
  if (!/^\d{6}$/.test(ct)) {
    issues.push(`cClassTrib inválido ("${ct}"); esperado 6 dígitos.`);
  }
  if (/^\d{3}$/.test(c) && /^\d{6}$/.test(ct) && !ct.startsWith(c)) {
    issues.push(`Incompatibilidade de prefixo: cClassTrib ${ct} não pertence ao CST ${c}.`);
  }

  if (!catalog) {
    return {
      valid: false,
      status: "fonte_indisponivel",
      issues: [...issues, "Catálogo oficial CST/cClassTrib não carregado localmente; compatibilidade de prefixo não comprova existência nem enquadramento."],
      cstEntry: null,
      classTribEntry: null,
    };
  }

  const cstEntry = (catalog.csts || []).find((x) => x.cst === c) ?? null;
  const classTribEntry = (catalog.classtribs || []).find((x) => x.cClassTrib === ct) ?? null;

  if (/^\d{3}$/.test(c) && !cstEntry) {
    issues.push(`CST ${c} não consta na tabela oficial carregada.`);
  } else if (cstEntry && (referenceDate < cstEntry.validFrom || referenceDate > cstEntry.validTo)) {
    issues.push(`CST ${c} fora de vigência na data ${referenceDate} (${cstEntry.validFrom} a ${cstEntry.validTo}).`);
  }

  if (/^\d{6}$/.test(ct) && !classTribEntry) {
    issues.push(`cClassTrib ${ct} não consta na tabela oficial carregada.`);
  } else if (classTribEntry) {
    if (classTribEntry.cst !== c) {
      issues.push(`cClassTrib ${ct} está vinculado ao CST ${classTribEntry.cst}, divergindo do CST ${c}.`);
    }
    if (referenceDate < classTribEntry.validFrom || referenceDate > classTribEntry.validTo) {
      issues.push(`cClassTrib ${ct} fora de vigência na data ${referenceDate} (${classTribEntry.validFrom} a ${classTribEntry.validTo}).`);
    }
    if (documentType === "NFE" && classTribEntry.indNfe === false) {
      issues.push(`cClassTrib ${ct} vedado para emissão em NF-e.`);
    }
    if (documentType === "NFCE" && classTribEntry.indNfce === false) {
      issues.push(`cClassTrib ${ct} vedado para emissão em NFC-e.`);
    }
  }

  return {
    valid: issues.length === 0,
    status: issues.length === 0 ? "compativel_na_tabela" : "divergente",
    issues,
    cstEntry,
    classTribEntry,
    notice: "A compatibilidade na tabela oficial não comprova sozinha o enquadramento tributário da mercadoria/operação.",
  };
}
