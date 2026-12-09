import { Buffer } from "node:buffer";
import { createHash, createPublicKey, randomUUID, verify } from "node:crypto";
import { z } from "zod";

export const archiveCategories = [
  "legislacao", "nota_tecnica", "ncm", "cest", "cst", "cclasstrib", "cfop",
  "ibs", "cbs", "imposto_seletivo", "tabela_tributaria", "beneficio", "reducao", "regime_especial",
];
export const archiveMaxBytes = 16 * 1024 * 1024;
const maxReviewBytes = 16 * 1024;
const uuid = z.string().uuid().transform((value) => value.toLowerCase());
const version = z.string().trim().min(1).max(120);
const reviewSchema = z.object({
  companyId: uuid,
  sourceId: uuid,
  legalDocumentId: uuid,
  series: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,95}$/),
  category: z.enum(archiveCategories),
  version,
  previousVersion: version.nullable(),
  event: z.enum(["publicacao", "revogacao"]),
  validFrom: z.string().date(),
  validTo: z.string().date().nullable(),
  documentUrl: z.string().max(2048),
  legalReference: z.string().trim().min(1).max(500),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict().superRefine((review, context) => {
  if (review.validTo && review.validTo < review.validFrom) {
    context.addIssue({ code: "custom", path: ["validTo"], message: "Fim de vigência anterior ao início." });
  }
  if (review.event === "revogacao" && (!review.previousVersion || review.validTo !== null)) {
    context.addIssue({ code: "custom", path: ["event"], message: "A revogação exige a versão anterior e não admite data final." });
  }
});

const officialPaths = new Map([
  ["www.planalto.gov.br", ["/ccivil_03/"]],
  ["www.in.gov.br", ["/web/dou/"]],
  ["www.confaz.fazenda.gov.br", ["/legislacao/"]],
  ["www.gov.br", ["/receitafederal/pt-br/", "/fazenda/pt-br/"]],
]);
const mediaTypes = new Set([
  "application/pdf", "application/json", "application/xml", "text/xml", "text/html", "text/plain",
  "text/csv", "application/zip", "application/x-zip-compressed", "application/octet-stream",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export function parseArchiveScope(companyId, sourceId) {
  return { companyId: uuid.parse(companyId), sourceId: uuid.parse(sourceId) };
}

class ArchiveFetchError extends Error {
  constructor(code, status = null) {
    super(`Não foi possível verificar a fonte (${code}${status === null ? "" : `, HTTP ${status}`}).`);
    this.code = code;
    this.status = status;
  }
}

function officialUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ArchiveFetchError("origem_nao_permitida");
  }
  const paths = officialPaths.get(url.hostname);
  if (
    typeof value !== "string" || value.length > 2048 || url.href !== value ||
    url.protocol !== "https:" || url.port || url.username || url.password ||
    url.search || url.hash || value.includes("?") || value.includes("#") ||
    /%(?:00|25|2e|2f|5c)/i.test(url.pathname) ||
    !paths?.some((prefix) => url.pathname.startsWith(prefix) && url.pathname.length > prefix.length)
  ) {
    throw new ArchiveFetchError("origem_nao_permitida");
  }
  return url.href;
}

export function readSignedReview(bytes, signatureText, publicKeyPem) {
  if (bytes.length < 1 || bytes.length > maxReviewBytes) throw new Error("Manifesto de revisão fora do limite permitido.");
  const base64 = signatureText.trim();
  if (!/^[A-Za-z0-9+/]{86}==$/.test(base64)) throw new Error("Assinatura de revisão inválida.");
  const signature = Buffer.from(base64, "base64");
  const key = createPublicKey(publicKeyPem);
  if (key.asymmetricKeyType !== "ed25519" || !verify(null, bytes, key, signature)) {
    throw new Error("Assinatura de revisão inválida.");
  }
  let json;
  try {
    json = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new Error("O manifesto de revisão deve ser JSON válido.");
  }
  const manifest = reviewSchema.parse(json);
  officialUrl(manifest.documentUrl);
  return {
    manifest,
    fingerprint: sha256(JSON.stringify(manifest)),
    keyFingerprint: sha256(key.export({ format: "der", type: "spki" })),
    bytes,
    signature,
  };
}

async function downloadOfficial(value, request) {
  const url = officialUrl(value);
  const signal = AbortSignal.timeout(15_000);
  let response;
  try {
    response = await request(url, { method: "GET", redirect: "manual", credentials: "omit", signal });
    if (response.redirected || response.status !== 200) throw new ArchiveFetchError("resposta_http", response.status);
    const mediaType = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
    if (!mediaTypes.has(mediaType)) throw new ArchiveFetchError("tipo_nao_permitido", response.status);
    if (Number(response.headers.get("content-length")) > archiveMaxBytes) {
      throw new ArchiveFetchError("arquivo_grande", response.status);
    }
    if (!response.body) throw new ArchiveFetchError("arquivo_vazio", response.status);
    const reader = response.body.getReader();
    const parts = [];
    let total = 0;
    try {
      while (true) {
        const { done, value: chunk } = await reader.read();
        if (done) break;
        total += chunk.byteLength;
        if (total > archiveMaxBytes) {
          void reader.cancel().catch(() => {});
          throw new ArchiveFetchError("arquivo_grande", response.status);
        }
        parts.push(chunk);
      }
    } finally {
      reader.releaseLock();
    }
    if (!total) throw new ArchiveFetchError("arquivo_vazio", response.status);
    const bytes = Buffer.concat(parts, total);
    return { bytes, mediaType, sha256: sha256(bytes), status: response.status };
  } catch (error) {
    if (!response?.bodyUsed) void response?.body?.cancel().catch(() => {});
    if (error instanceof ArchiveFetchError) throw error;
    throw new ArchiveFetchError(signal.aborted ? "tempo_limite" : "falha_de_rede");
  }
}

export function monitorArchiveSource(store, scope, request = fetch) {
  const checkedScope = parseArchiveScope(scope.companyId, scope.sourceId);
  return store.withSource(checkedScope, async (db, source) => {
    if (source.access_mode !== "monitor_url") throw new Error("A fonte não está habilitada para monitoramento por URL.");
    const url = source.url ?? "";
    const state = await db.getCheck();
    const last = state?.url === url ? state : undefined;
    let snapshot;
    try {
      snapshot = await downloadOfficial(url, request);
    } catch (error) {
      if (!(error instanceof ArchiveFetchError)) throw error;
      if (!last?.failure_open) {
        await db.alert(`falha:${randomUUID()}`, "acervo_falha_sincronizacao", error.message);
      }
      await db.saveCheck({ url, sha256: last?.sha256 ?? null, failed: true, availability: "indisponivel", status: error.status });
      return { state: "indisponivel", code: error.code };
    }
    const previous = last?.sha256 ?? null;
    const changed = previous !== snapshot.sha256;
    const availability = previous && changed ? "alterado" : "disponivel";
    if (changed && !(await db.hasArchivedHash(url, snapshot.sha256))) {
      const key = sha256(JSON.stringify([url, previous, snapshot.sha256]));
      await db.alert(
        `observacao:${key}`,
        previous ? "acervo_diferenca_detectada" : "acervo_publicacao_detectada",
        previous
          ? "A fonte publicou conteúdo diferente da última verificação. Aguardando revisão oficial."
          : "Foi encontrado conteúdo ainda não arquivado na fonte oficial. Aguardando revisão.",
      );
    }
    await db.saveCheck({ url, sha256: snapshot.sha256, failed: false, availability, status: snapshot.status });
    return { state: availability, sha256: snapshot.sha256 };
  });
}

export async function importReviewedVersion(store, { bytes, signatureText, publicKeyPem }, request = fetch) {
  const review = readSignedReview(bytes, signatureText, publicKeyPem);
  const manifest = review.manifest;
  return store.withSource(manifest, async (db, source) => {
    officialUrl(source.url);
    const existing = await db.findVersion(manifest.series, manifest.version);
    if (existing) {
      if (existing.manifest_sha256 !== review.fingerprint) throw new Error("Essa versão já foi registrada com outros metadados.");
      return { state: "ja_importada", id: existing.id };
    }
    const document = await db.findLegalDocument(manifest.legalDocumentId);
    if (
      !document || document.is_example || !document.verified_at || !document.verified_by ||
      document.verified_by === document.created_by || document.url !== manifest.documentUrl ||
      document.reference !== manifest.legalReference || document.content_hash !== manifest.sha256
    ) {
      throw new Error("O documento oficial não está verificado ou não corresponde à revisão assinada.");
    }
    const head = await db.findHead(manifest.series);
    if ((head?.version ?? null) !== manifest.previousVersion) {
      throw new Error("A versão anterior não corresponde à última versão registrada.");
    }
    if (head && (head.category !== manifest.category || manifest.validFrom < head.valid_from)) {
      throw new Error("A categoria deve permanecer a mesma e o início de vigência não pode retroceder na série.");
    }
    if (manifest.event === "revogacao" && (
      !head || head.event !== "publicacao" || head.sha256 === manifest.sha256 ||
      head.legal_document_id === manifest.legalDocumentId
    )) {
      throw new Error("A revogação exige uma publicação anterior e um ato oficial de revogação distinto.");
    }
    const snapshot = await downloadOfficial(manifest.documentUrl, request);
    if (snapshot.sha256 !== manifest.sha256) {
      throw new Error("O conteúdo oficial não corresponde ao hash revisado. Faça uma nova revisão antes de importar.");
    }
    const change = manifest.event === "revogacao" ? "revogacao" : !head ? "nova" :
      head.sha256 !== snapshot.sha256 ? "conteudo" : "metadados";
    const id = await db.insertVersion({ review, document, head, snapshot, change });
    const kinds = {
      nova: "acervo_publicacao_confirmada",
      conteudo: "acervo_versao_alterada",
      metadados: "acervo_versao_registrada",
      revogacao: "acervo_revogacao_confirmada",
    };
    const subject = `${manifest.series} · ${manifest.version} · ${manifest.legalReference}`;
    await db.alert(`versao:${id}`, kinds[change], manifest.event === "revogacao"
      ? `${subject}. Revogação da versão ${head.version} com efeito em ${manifest.validFrom}.`
      : `${subject}. Versão oficial registrada, com início de vigência em ${manifest.validFrom}.`);
    return { state: "importada", id, change };
  });
}
