import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { LEGAL_BASE } from "./reforma-tributaria.mjs";
import { getDataDir } from "./store.mjs";

export const VALIDITY_STATES = [
  "vigente",
  "vigencia_futura",
  "revogada",
  "alterada",
  "vigencia_condicionada",
  "transicao",
];

function stripHtml(text) {
  return String(text || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractNormativeMetadata(rawText, { fileName = "documento.txt", format = "txt" } = {}) {
  const cleanText = format === "html" || format === "xml" ? stripHtml(rawText) : String(rawText || "");
  const limited = cleanText.slice(0, 250_000);

  const ncms = [...new Set((limited.match(/\b\d{4}\.\d{2}\.\d{2}\b/g) || []).map((x) => x.replace(/\./g, "")))].slice(0, 100);
  const cests = [...new Set((limited.match(/\b\d{2}\.\d{3}\.\d{2}\b/g) || []).map((x) => x.replace(/\./g, "")))].slice(0, 100);
  const artigos = [...new Set(limited.match(/\bArt\.?\s*\d+[º°]?(?:-[A-Z])?/gi) || [])].slice(0, 60);
  const anexos = [...new Set(limited.match(/\bAnexo\s+[IVXLCDM0-9]+/gi) || [])].slice(0, 30);
  const datas = [...new Set(limited.match(/\b\d{2}\/\d{2}\/\d{4}\b/g) || [])].slice(0, 30);
  const percentuais = [...new Set(limited.match(/\b\d{1,3}(?:,\d{1,2})?\s*%/g) || [])].slice(0, 30);
  const cClassTribs = [...new Set(limited.match(/\bcClassTrib[:\s]+(\d{6})\b/gi) || [])].slice(0, 30);

  const normaMatch = limited.match(
    /\b(Lei Complementar|Emenda Constitucional|Decreto|Resolução CGSN|Resolução GECEX|Instrução Normativa|Convênio ICMS|Protocolo ICMS|Ajuste SINIEF|Nota Técnica|Informe Técnico|Ato Conjunto)\s*(?:n[º°.]?\s*)?[\d./-]+/i,
  );

  const hasRevogacao = /\brevogad[ao]|fica revogad[ao]\b/i.test(limited);
  const hasVigenciaFutura = /\bentra em vigor em\s+\d{2}\/\d{2}\/202[7-9]|a partir de\s+1[º°]?\s+de\s+janeiro\s+de\s+202[7-9]|203[0-3]\b/i.test(limited);

  const sha256 = createHash("sha256").update(Buffer.from(String(rawText || ""), "utf8")).digest("hex");

  return {
    id: randomUUID(),
    fileName,
    format,
    sha256,
    normaIdentificada: normaMatch ? normaMatch[0].trim() : fileName,
    artigos,
    anexos,
    ncms,
    cests,
    cClassTribs,
    percentuais,
    datasEncontradas: datas,
    vigenciaEstado: hasRevogacao ? "revogada" : hasVigenciaFutura ? "vigencia_futura" : "vigente",
    trechoInicial: limited.slice(0, 400),
    revisaoHumanaObrigatoria: true,
    aprovadaComoRegra: false,
    importedAt: new Date().toISOString(),
    aviso:
      "Extração automatizada tratada como dado não confiável até revisão técnica humana. Nenhuma regra fiscal definitiva é criada ou gravada no ANSG automaticamente.",
  };
}

export async function saveProcessedDocument(doc, rawContent, dataDir = getDataDir()) {
  const dir = join(dataDir, "library");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const rawPath = join(dir, `${doc.sha256}.${doc.format || "txt"}`);
  await writeFile(rawPath, String(rawContent || ""), { encoding: "utf8", mode: 0o600 });

  const indexPath = join(dir, "index.json");
  let list = [];
  try {
    list = JSON.parse(await readFile(indexPath, "utf8"));
    if (!Array.isArray(list)) list = [];
  } catch {
    list = [];
  }
  if (!list.some((item) => item.sha256 === doc.sha256)) {
    list.unshift(doc);
    const tmp = `${indexPath}.${randomUUID()}.tmp`;
    try {
      await writeFile(tmp, JSON.stringify(list.slice(0, 300), null, 2), { flag: "wx", mode: 0o600, encoding: "utf8" });
      await rename(tmp, indexPath);
    } finally {
      await rm(tmp, { force: true }).catch(() => {});
    }
  }
  return doc;
}

export async function searchDigitalLibrary(filters = {}, dataDir = getDataDir()) {
  let userDocs = [];
  try {
    userDocs = JSON.parse(await readFile(join(dataDir, "library", "index.json"), "utf8"));
    if (!Array.isArray(userDocs)) userDocs = [];
  } catch {
    userDocs = [];
  }

  const combined = [
    ...LEGAL_BASE.map((l) => ({
      id: l.id,
      tipo: "norma_oficial",
      norma: l.norma,
      orgao: l.orgao,
      publicacao: l.publicacao,
      vigencia: l.vigencia,
      vigenciaEstado: l.id.includes("2026") || l.id.includes("2025") ? "vigente" : "transicao",
      tributo: "IBS/CBS/Reforma",
      url: l.url,
      resumo: l.resumo,
      ncms: [],
      cests: [],
      revisaoHumanaObrigatoria: false,
    })),
    ...userDocs.map((d) => ({
      id: d.id,
      tipo: "documento_importado",
      norma: d.normaIdentificada,
      orgao: "Importação local (aguardando revisão)",
      publicacao: d.importedAt.slice(0, 10),
      vigencia: d.datasEncontradas?.[0] || "Verificar no documento",
      vigenciaEstado: d.vigenciaEstado,
      tributo: d.ncms?.length ? "NCM/IBS/CBS" : "Geral",
      url: null,
      resumo: d.trechoInicial,
      ncms: d.ncms || [],
      cests: d.cests || [],
      sha256: d.sha256,
      revisaoHumanaObrigatoria: true,
    })),
  ];

  const q = String(filters.q || "").trim().toLowerCase();
  const ncm = String(filters.ncm || "").replace(/\D/g, "");
  const vigenciaEstado = String(filters.vigenciaEstado || "").trim();

  const items = combined.filter((item) => {
    if (vigenciaEstado && item.vigenciaEstado !== vigenciaEstado) return false;
    if (ncm && !(item.ncms || []).some((code) => code.startsWith(ncm))) return false;
    if (q) {
      const hay = `${item.norma} ${item.orgao} ${item.resumo} ${item.tributo}`.toLowerCase();
      return hay.includes(q);
    }
    return true;
  });

  return { total: items.length, items };
}
