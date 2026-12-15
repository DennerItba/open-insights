import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getDataDir } from "./store.mjs";

export const RFB_RTC_ONLINE_BASE =
  "https://piloto-cbs.tributos.gov.br/servico/calculadora-consumo/api/calculadora/dados-abertos";
export const RFB_RTC_LOCAL_BASE = "http://127.0.0.1:8080/api/calculadora/dados-abertos";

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
      reducaoIbsMun:
        row.reducaoIbsMun != null
          ? Number(row.reducaoIbsMun)
          : row.percentualReducaoIbsMun != null
            ? Number(row.percentualReducaoIbsMun)
            : null,
      reducaoCbs: row.reducaoCbs != null ? Number(row.reducaoCbs) : row.p_red_cbs != null ? Number(row.p_red_cbs) : null,
      nomenclatura: row.nomenclatura ? String(row.nomenclatura).trim() : null,
      creditoOperacaoAntecedente: row.creditoOperacaoAntecedente ? String(row.creditoOperacaoAntecedente).trim() : null,
      fundamentoTexto: row.fundamentoTexto ? String(row.fundamentoTexto).trim().slice(0, 1200) : null,
      updatedAt: normalizeDateIso(row.updatedAt ?? row.dataAtualizacao) || null,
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
    sourceOrigin: String(meta.sourceOrigin || "manual").trim(),
    version: String(meta.version || "IT 2025.002").trim(),
    versionDescription: String(meta.versionDescription || "").trim(),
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
    sourceOrigin: catalogBody.sourceOrigin,
    version: catalogBody.version,
    versionDescription: catalogBody.versionDescription,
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

async function fetchJsonStrict(url, fetchImpl, timeoutMs = 15_000) {
  const res = await fetchImpl(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": "WDTECH-Fiscal-Manager/1.2",
    },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ao consultar ${url}`);
  }
  const ct = String(res.headers?.get?.("content-type") || "");
  if (ct && !ct.toLowerCase().includes("json")) {
    throw new Error(`Resposta inesperada (não JSON) ao consultar ${url}`);
  }
  return await res.json();
}

function mapRfbOpenDataToRtcCatalog({ versao, cstsRaw, classtribsRaw, fundamentosRaw = [] }) {
  if (!Array.isArray(cstsRaw) || cstsRaw.length === 0) {
    throw new Error("A API oficial da Receita Federal retornou lista vazia de CST IBS/CBS.");
  }
  if (!Array.isArray(classtribsRaw) || classtribsRaw.length === 0) {
    throw new Error("A API oficial da Receita Federal retornou lista vazia de cClassTrib.");
  }

  const fundByCode = new Map();
  if (Array.isArray(fundamentosRaw)) {
    for (const f of fundamentosRaw) {
      const code = String(f?.codigoClassificacaoTributaria || "").trim();
      if (code && !fundByCode.has(code)) {
        fundByCode.set(code, f);
      }
    }
  }

  const ctsByCst = new Map();
  for (const ct of classtribsRaw) {
    const code = String(ct?.codigo || "").trim();
    if (!/^\d{6}$/.test(code)) continue;
    const cstCode = code.slice(0, 3);
    if (!ctsByCst.has(cstCode)) ctsByCst.set(cstCode, []);
    ctsByCst.get(cstCode).push(ct);
  }

  const csts = [];
  for (const row of cstsRaw) {
    const cst = String(row?.codigo || "").trim();
    if (!/^\d{3}$/.test(cst)) continue;
    const desc = String(row?.descricao || "").trim();
    const descLower = desc.toLowerCase();
    const linked = ctsByCst.get(cst) || [];
    const hasReducao =
      descLower.includes("reduz") ||
      linked.some(
        (x) =>
          Boolean(x?.possuiPercentualReducao) ||
          Number(x?.percentualReducaoIbsUf || 0) > 0 ||
          Number(x?.percentualReducaoCbs || 0) > 0,
      );
    const hasDif = descLower.includes("diferimento") || cst === "510" || cst === "515";
    const hasMono = descLower.includes("monof") || cst === "620";
    const hasCredPres = linked.some(
      (x) => Boolean(x?.indicaCreditoPresumidoAdquirente) || Boolean(x?.indicaCreditoPresumidoFornecedor),
    );
    const isTributado = !["400", "410", "550", "800", "810", "811", "820", "830"].includes(cst);

    csts.push({
      cst,
      descricao: desc,
      indGIbsCbs: isTributado,
      indGIbsCbsMono: hasMono,
      indGRed: hasReducao,
      indGDif: hasDif,
      indGTransfCred: cst === "800",
      indGCredPres: hasCredPres,
      validFrom: "2026-01-01",
      validTo: "9999-12-31",
    });
  }

  const classtribs = [];
  for (const ct of classtribsRaw) {
    const code = String(ct?.codigo || "").trim();
    if (!/^\d{6}$/.test(code)) continue;
    const cst = code.slice(0, 3);
    const fund = fundByCode.get(code) || null;
    const tiposDfe = Array.isArray(ct?.tiposDfeClassificacao) ? ct.tiposDfeClassificacao : [];
    const hasDfeList = tiposDfe.length > 0;
    const indNfe = hasDfeList ? tiposDfe.some((d) => Number(d?.tipo) === 55) : true;
    const indNfce = hasDfeList ? tiposDfe.some((d) => Number(d?.tipo) === 65) : true;

    const textoCurto = String(fund?.textoCurto || "").trim();
    const lc214 = textoCurto ? `LC 214/2025 — ${textoCurto}` : "LC 214/2025";
    const anexoMatch = /Anexo\s+[IVXLCDM]+/i.exec(String(ct?.descricao || "") + " " + String(fund?.texto || ""));

    classtribs.push({
      cst,
      cClassTrib: code,
      nome: String(ct?.descricaoTratamentoTributario || ct?.descricao || "").trim(),
      descricao: String(ct?.descricao || "").trim(),
      lc214,
      fundamentoTexto: String(fund?.texto || "").trim(),
      tipoAliquota: String(ct?.tipoAliquota || "").trim(),
      reducaoIbs: ct?.percentualReducaoIbsUf != null ? Number(ct.percentualReducaoIbsUf) : null,
      reducaoIbsMun: ct?.percentualReducaoIbsMun != null ? Number(ct.percentualReducaoIbsMun) : null,
      reducaoCbs: ct?.percentualReducaoCbs != null ? Number(ct.percentualReducaoCbs) : null,
      nomenclatura: ct?.nomenclatura ? String(ct.nomenclatura).trim() : null,
      creditoOperacaoAntecedente: ct?.creditoOperacaoAntecedente ? String(ct.creditoOperacaoAntecedente).trim() : null,
      anexo: anexoMatch ? anexoMatch[0] : null,
      indNfe,
      indNfce,
      updatedAt: normalizeDateIso(ct?.dataAtualizacao) || null,
      validFrom: "2026-01-01",
      validTo: "9999-12-31",
    });
  }

  const dbVersion = String(versao?.versaoDb || "").trim();
  const publishedAt = normalizeDateIso(versao?.dataVersaoDb) || new Date().toISOString().slice(0, 10);
  const versionLabel = dbVersion ? `RFB ${dbVersion} (${publishedAt})` : `RFB ${publishedAt}`;

  return {
    csts,
    classtribs,
    versionLabel,
    publishedAt,
    versionDescription: String(versao?.descricaoVersaoDb || "").trim(),
  };
}

function diffRtcCatalogs(prevCatalog, nextCatalog) {
  if (!prevCatalog) {
    return {
      changed: true,
      initialSync: true,
      previousVersion: null,
      addedCsts: nextCatalog.csts.length,
      removedCsts: 0,
      addedClassTribs: nextCatalog.classtribs.length,
      removedClassTribs: 0,
      updatedClassTribs: 0,
    };
  }

  const prevCstSet = new Set((prevCatalog.csts || []).map((c) => c.cst));
  const nextCstSet = new Set((nextCatalog.csts || []).map((c) => c.cst));
  const prevCtMap = new Map((prevCatalog.classtribs || []).map((c) => [c.cClassTrib, c]));
  const nextCtMap = new Map((nextCatalog.classtribs || []).map((c) => [c.cClassTrib, c]));

  let addedCsts = 0;
  let removedCsts = 0;
  for (const c of nextCstSet) if (!prevCstSet.has(c)) addedCsts += 1;
  for (const c of prevCstSet) if (!nextCstSet.has(c)) removedCsts += 1;

  let addedClassTribs = 0;
  let removedClassTribs = 0;
  let updatedClassTribs = 0;
  for (const [code, row] of nextCtMap.entries()) {
    const old = prevCtMap.get(code);
    if (!old) {
      addedClassTribs += 1;
    } else if (
      old.descricao !== row.descricao ||
      old.nome !== row.nome ||
      old.reducaoIbs !== row.reducaoIbs ||
      old.reducaoCbs !== row.reducaoCbs ||
      old.lc214 !== row.lc214
    ) {
      updatedClassTribs += 1;
    }
  }
  for (const code of prevCtMap.keys()) {
    if (!nextCtMap.has(code)) removedClassTribs += 1;
  }

  const changed =
    prevCatalog.version !== nextCatalog.version ||
    addedCsts > 0 ||
    removedCsts > 0 ||
    addedClassTribs > 0 ||
    removedClassTribs > 0 ||
    updatedClassTribs > 0;

  return {
    changed,
    initialSync: false,
    previousVersion: prevCatalog.version || null,
    addedCsts,
    removedCsts,
    addedClassTribs,
    removedClassTribs,
    updatedClassTribs,
  };
}

/**
 * Sincroniza automaticamente as tabelas oficiais de CST IBS/CBS e cClassTrib
 * direto da API de Dados Abertos da Receita Federal do Brasil (piloto-cbs.tributos.gov.br),
 * com fallback automático para a calculadora RFB embarcada (127.0.0.1:8080) quando offline.
 */
export async function syncOfficialRtcFromRfb({
  dataDir = getDataDir(),
  referenceDate = new Date().toISOString().slice(0, 10),
  fetchImpl = fetch,
  allowLocalFallback = true,
} = {}) {
  const refDate = /^\d{4}-\d{2}-\d{2}$/.test(String(referenceDate || ""))
    ? String(referenceDate)
    : new Date().toISOString().slice(0, 10);

  const tryBase = async (baseUrl, originId, sourceLabel, timeoutMs) => {
    const [versao, cstsRaw, classtribsRaw, fundamentosRaw] = await Promise.all([
      fetchJsonStrict(`${baseUrl}/versao`, fetchImpl, timeoutMs).catch(() => null),
      fetchJsonStrict(`${baseUrl}/situacoes-tributarias/cbs-ibs?data=${encodeURIComponent(refDate)}`, fetchImpl, timeoutMs),
      fetchJsonStrict(`${baseUrl}/classificacoes-tributarias/cbs-ibs?data=${encodeURIComponent(refDate)}`, fetchImpl, timeoutMs),
      fetchJsonStrict(`${baseUrl}/fundamentacoes-legais?data=${encodeURIComponent(refDate)}`, fetchImpl, timeoutMs).catch(() => []),
    ]);
    return { versao, cstsRaw, classtribsRaw, fundamentosRaw, originId, sourceLabel };
  };

  let fetched;
  let onlineError = null;
  try {
    fetched = await tryBase(
      RFB_RTC_ONLINE_BASE,
      "rfb_online",
      "Receita Federal do Brasil — API Oficial Dados Abertos RTC (piloto-cbs.tributos.gov.br)",
      15_000,
    );
  } catch (err) {
    onlineError = err instanceof Error ? err.message : "API online da Receita Federal indisponível";
    if (!allowLocalFallback) {
      throw new Error(`Falha ao consultar tabelas IBS/CBS na Receita Federal: ${onlineError}`);
    }
    try {
      fetched = await tryBase(
        RFB_RTC_LOCAL_BASE,
        "rfb_local_fallback",
        "Receita Federal do Brasil — Base Oficial RTC Embarcada (Offline)",
        6_000,
      );
    } catch {
      throw new Error(
        `Não foi possível consultar a Receita Federal online (${onlineError}) nem a base RFB local. A última versão válida local foi preservada.`,
      );
    }
  }

  const mapped = mapRfbOpenDataToRtcCatalog(fetched);

  let prevCatalog = null;
  try {
    prevCatalog = (await loadLocalRtcCatalog(dataDir)).catalog;
  } catch {
    // Primeira sincronização
  }

  const imported = await importRtcCatalog(
    { csts: mapped.csts, classtribs: mapped.classtribs },
    {
      source: fetched.sourceLabel,
      sourceOrigin: fetched.originId,
      version: mapped.versionLabel,
      versionDescription: mapped.versionDescription,
      publishedAt: mapped.publishedAt,
    },
    dataDir,
  );

  const diff = diffRtcCatalogs(prevCatalog, imported.catalog);

  return {
    ok: true,
    origin: fetched.originId,
    fallbackUsed: fetched.originId !== "rfb_online",
    onlineError,
    version: mapped.versionLabel,
    publishedAt: mapped.publishedAt,
    description: mapped.versionDescription,
    snapshot: imported.snapshot,
    catalog: imported.catalog,
    diff,
  };
}

/**
 * Garante que o catálogo IBS/CBS oficial esteja atualizado (usado na inicialização automática).
 */
export async function ensureRtcCatalogFresh({
  dataDir = getDataDir(),
  maxAgeMs = 24 * 60 * 60 * 1000,
  fetchImpl = fetch,
  allowLocalFallback = true,
} = {}) {
  try {
    const { snapshot } = await loadLocalRtcCatalog(dataDir);
    const checkedMs = snapshot?.checkedAt ? Date.parse(snapshot.checkedAt) : 0;
    const isFromOfficialRfb = snapshot?.sourceOrigin === "rfb_online" || snapshot?.sourceOrigin === "rfb_local_fallback";
    if (isFromOfficialRfb && Number.isFinite(checkedMs) && Date.now() - checkedMs < maxAgeMs) {
      return { skipped: true, reason: "recente", snapshot };
    }
  } catch {
    // Ainda não existe catálogo local
  }
  const synced = await syncOfficialRtcFromRfb({ dataDir, fetchImpl, allowLocalFallback });
  return { skipped: false, ...synced };
}
