import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getDataDir } from "./store.mjs";

// Segmentos oficiais do Convênio ICMS 142/2018 (Anexos II a XXVI — CONFAZ)
export const CONFAZ_CEST_SEGMENTS = {
  "01": "Autopeças",
  "02": "Bebidas alcoólicas, exceto cerveja e chope",
  "03": "Cervejas, chopes, refrigerantes, águas e outras bebidas",
  "04": "Cigarros e outros produtos derivados do fumo",
  "05": "Cimentos",
  "06": "Combustíveis e lubrificantes",
  "07": "Energia elétrica",
  "08": "Ferramentas",
  "09": "Lâmpadas, reatores e starter",
  "10": "Materiais de construção e congêneres",
  "11": "Materiais de limpeza",
  "12": "Materiais elétricos",
  "13": "Medicamentos de uso humano e outros produtos farmacêuticos",
  "14": "Papéis, plásticos, produtos cerâmicos e vidros",
  "15": "Plásticos (revogado/incorporado conforme anexos vigentes)",
  "16": "Pneumáticos, câmaras de ar e protetores de borracha",
  "17": "Produtos alimentícios",
  "18": "Produtos cerâmicos (conforme anexos vigentes)",
  "19": "Produtos de papelaria",
  "20": "Produtos de perfumaria e de higiene pessoal e cosméticos",
  "21": "Produtos eletrônicos, eletroeletrônicos e eletrodomésticos",
  "22": "Rações para animais domésticos",
  "23": "Sorvetes e preparados para fabricação de sorvetes em máquinas",
  "24": "Tintas e vernizes",
  "25": "Veículos automotores",
  "26": "Veículos de duas e três rodas motorizados",
  "27": "Vidros (conforme anexos vigentes)",
  "28": "Venda de mercadorias pelo sistema porta a porta",
};

export function normalizeCest(value) {
  if (typeof value !== "string") return "";
  const digits = value.replace(/\D/g, "");
  return /^[0-9]{7}$/.test(digits) ? digits : "";
}

export function formatCest(digits) {
  const d = normalizeCest(digits);
  if (!d) return "";
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 7)}`;
}

export function getCestSegment(cestDigits) {
  const d = normalizeCest(cestDigits);
  if (!d) return null;
  const seg = d.slice(0, 2);
  return {
    code: seg,
    name: CONFAZ_CEST_SEGMENTS[seg] || "Segmento não mapeado",
  };
}

export async function loadLocalCestCatalog(dataDir = getDataDir()) {
  const filePath = join(dataDir, "cest-current.json");
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.entries)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function importLocalCestCatalog(entries, meta = {}, dataDir = getDataDir()) {
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 50000) {
    throw new Error("Informe uma lista válida de registros CEST (1 a 50.000 itens).");
  }
  const normalized = [];
  for (const item of entries) {
    const cest = normalizeCest(String(item.cest || item.codigo || ""));
    if (!cest) continue;
    const ncms = Array.isArray(item.ncms)
      ? item.ncms.map((n) => String(n).replace(/\D/g, "")).filter((n) => /^[0-9]{2,8}$/.test(n))
      : typeof item.ncm === "string"
        ? item.ncm.split(/[;,/\s]+/).map((n) => n.replace(/\D/g, "")).filter((n) => /^[0-9]{2,8}$/.test(n))
        : [];
    const seg = getCestSegment(cest);
    normalized.push({
      cest,
      formatted: formatCest(cest),
      segmentCode: seg?.code || cest.slice(0, 2),
      segmentName: seg?.name || "",
      description: String(item.description || item.descricao || "").trim(),
      ncms,
      validFrom: item.validFrom || null,
      validTo: item.validTo || null,
      act: String(item.act || meta.act || "Convênio ICMS 142/2018 (CONFAZ)").trim(),
    });
  }
  if (!normalized.length) {
    throw new Error("Nenhum registro CEST válido de 7 dígitos foi encontrado.");
  }
  const payload = {
    schemaVersion: 1,
    source: meta.source || "CONFAZ — Convênio ICMS 142/2018 (importação local)",
    act: meta.act || "Convênio ICMS 142/2018",
    importedAt: new Date().toISOString(),
    count: normalized.length,
    entries: normalized,
  };
  const jsonText = JSON.stringify(payload, null, 2);
  payload.sha256 = createHash("sha256").update(jsonText).digest("hex");

  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const filePath = join(dataDir, "cest-current.json");
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(payload, null, 2), { flag: "wx", mode: 0o600, encoding: "utf8" });
    await rename(tmp, filePath);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
  return payload;
}

export function matchCestForNcm(ncmCode, localCatalog, ansgCestRows = []) {
  const ncmDigits = String(ncmCode || "").replace(/\D/g, "");
  const matches = new Map();

  if (localCatalog && Array.isArray(localCatalog.entries) && ncmDigits.length >= 2) {
    for (const entry of localCatalog.entries) {
      const matchedPrefix = (entry.ncms || []).find((prefix) => ncmDigits.startsWith(prefix));
      if (matchedPrefix) {
        matches.set(entry.cest, {
          cest: entry.cest,
          formatted: entry.formatted || formatCest(entry.cest),
          segmentCode: entry.segmentCode,
          segmentName: entry.segmentName,
          description: entry.description,
          matchedNcmPrefix: matchedPrefix,
          act: entry.act,
          validFrom: entry.validFrom,
          validTo: entry.validTo,
          source: localCatalog.source,
        });
      }
    }
  }

  for (const row of ansgCestRows) {
    const cest = normalizeCest(String(row.codigo || row.cd_cest || ""));
    if (!cest || matches.has(cest)) continue;
    const seg = getCestSegment(cest);
    matches.set(cest, {
      cest,
      formatted: formatCest(cest),
      segmentCode: seg?.code || cest.slice(0, 2),
      segmentName: seg?.name || "",
      description: String(row.descricao || "").trim(),
      matchedNcmPrefix: ncmDigits || null,
      act: "Convênio ICMS 142/2018 (vínculo observado no ANSG)",
      validFrom: null,
      validTo: null,
      source: "ERP ANSG (tb_cest / tb_ncm)",
    });
  }

  const list = [...matches.values()].sort((a, b) => a.cest.localeCompare(b.cest));
  return {
    ncm: ncmDigits,
    candidates: list,
    multipleMatches: list.length > 1,
    legalNotice:
      "A existência de CEST relacionado ao NCM não presume substituição tributária. Verifique descrição legal da mercadoria, exceções, convênios/protocolos e legislação estadual da UF.",
  };
}
