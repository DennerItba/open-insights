import { z } from "zod";

const id = z.string().uuid();
const date = z.string().date();
const scalar = z.union([z.string(), z.number().finite(), z.boolean()]);
const record = z.record(z.unknown());
const companyRow = z.object({ id, company_id: id });

export const classificationRows = {
  company: z.object({ id, uf: z.string().nullable(), regime: z.string() }),
  product: companyRow.extend({
    description: z.string().nullable(), ncm: z.string().nullable(), cest: z.string().nullable(),
    gtin: z.string().nullable(), origem: z.string().nullable(), fiscal: record, synced_at: z.string(),
  }),
  context: companyRow.extend({ product_id: id, context: record, fiscal: record, synced_at: z.string() }),
  rule: companyRow.extend({
    code: z.string(), version: z.number().int(), tax: z.string(), scope: z.unknown(), outputs: z.unknown(),
    status: z.enum(["aprovada", "revogada"]), valid_from: date, valid_to: date.nullable(),
    document_id: id.nullable(), justification: z.string(), created_by: id,
    approved_by: id.nullable(), approved_at: z.string().nullable(),
  }),
  document: companyRow.extend({
    source_id: id.nullable(), url: z.string().nullable(), reference: z.string(), content_hash: z.string().nullable(),
    created_by: id, verified_by: id.nullable(), verified_at: z.string().nullable(), is_example: z.boolean(),
  }),
  archive: companyRow.extend({
    source_id: id, previous_id: id.nullable(), series: z.string(), version: z.string(),
    event: z.enum(["publicacao", "revogacao"]), valid_from: date, valid_to: date.nullable(),
    legal_reference: z.string(), document_url: z.string(), sha256: z.string(),
  }),
};

type Row<K extends keyof typeof classificationRows> = z.infer<(typeof classificationRows)[K]>;
export type FiscalCatalog = { company: Row<"company">; rules: Row<"rule">[]; documents: Row<"document">[]; archive: Row<"archive">[] };
export type FiscalSubject = { product: Row<"product">; contexts: Row<"context">[] };
type Archive = Row<"archive">;
type Scalar = z.infer<typeof scalar>;

const key = "[a-zA-Z][a-zA-Z0-9_]{0,63}";
const inputKey = new RegExp(`^(?:empresa\\.(?:uf|regime)|produto\\.(?:ncm|cest|gtin|origem)|contexto\\.${key})$`);
const outputKey = new RegExp(`^(?:produto\\.(?:ncm|cest|origem)|(?:produto|contexto)\\.fiscal\\.${key})$`);
const predicate = z.record(z.string().regex(inputKey), scalar.array().min(1).max(100))
  .refine((fields) => Object.keys(fields).length <= 32);
const scopeSchema = z.object({
  schemaVersion: z.literal(1), archiveVersionId: id, priority: z.number().int().safe(),
  when: predicate,
  exceptWhen: predicate.refine((fields) => Object.keys(fields).length > 0).array().max(32),
}).strict();
const outputsSchema = z.record(z.string().regex(outputKey), scalar).refine((fields) => {
  const entries = Object.entries(fields);
  return entries.length > 0 && entries.length <= 32 && entries.every(([field, value]) => {
    if (field === "produto.ncm") return typeof value === "string" && /^[0-9]{8}$/.test(value);
    if (field === "produto.cest") return typeof value === "string" && /^[0-9]{7}$/.test(value);
    return typeof value !== "string" || value.trim().length > 0;
  });
});

type Evidence = {
  ruleId: string; code: string; version: number; tax: string; priority: number;
  archiveId: string; series: string; archiveVersion: string; documentUrl: string; legalReference: string;
  sha256: string; justification: string; approvedAt: string; validFrom: string; validTo: string | null;
  revocation: { id: string; effectiveFrom: string; legalReference: string; documentUrl: string; sha256: string } | null;
};
type Decision = {
  contextId: string | null; field: string; current: Scalar | null; expected: Scalar; evidence: Evidence[];
};
type Candidate = { contextId: string | null; evidence: Evidence; selected: boolean };

function available(value: unknown): value is Scalar {
  return (typeof value === "string" && value.trim() !== "") || typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value));
}

function own(data: Record<string, unknown> | undefined, field: string | undefined) {
  return data && field && Object.hasOwn(data, field) ? data[field] : undefined;
}

function match(conditions: z.infer<typeof predicate>, get: (field: string) => unknown) {
  let missing = false;
  for (const [field, choices] of Object.entries(conditions)) {
    const value = get(field);
    if (!available(value)) missing = true;
    else if (!choices.includes(value)) return false;
  }
  return missing ? undefined : true;
}

export function validGtin(value: string) {
  if (!/^(?:[0-9]{8}|[0-9]{12,14})$/.test(value) || /^0+$/.test(value)) return false;
  let sum = 0;
  for (let i = value.length - 2, weight = 3; i >= 0; i--, weight = 4 - weight) sum += Number(value[i]) * weight;
  return (10 - sum % 10) % 10 === Number(value.at(-1));
}

function within(on: string, start: string, end: string | null) {
  return start <= on && (end === null || on <= end);
}

function sameSeries(a: Archive, b: Archive) {
  return a.company_id === b.company_id && a.source_id === b.source_id && a.series === b.series;
}

function verifiedPublication(row: Archive | undefined, document: Row<"document"> | undefined): row is Archive {
  return Boolean(row && row.event === "publicacao" && document && !document.is_example &&
    document.verified_by && document.verified_at && document.verified_by !== document.created_by &&
    document.source_id === row.source_id && document.url === row.document_url &&
    document.content_hash === row.sha256 && document.reference === row.legal_reference);
}

export function evaluateClassification(catalog: FiscalCatalog, subject: FiscalSubject, on: string) {
  date.parse(on);
  const { company, rules, archive, documents } = catalog;
  const { product, contexts } = subject;
  if (product.company_id !== company.id || [...rules, ...archive, ...documents].some((row) => row.company_id !== company.id) ||
    contexts.some((row) => row.company_id !== company.id || row.product_id !== product.id) ||
    new Set(contexts.map((row) => row.id)).size !== contexts.length) {
    throw new Error("Os dados da simulação não pertencem ao escopo solicitado.");
  }

  const blockers = new Set<string>();
  if (!product.ncm || !/^[0-9]{8}$/.test(product.ncm)) blockers.add("NCM ausente ou fora do formato de oito dígitos.");
  if (!product.cest || !/^[0-9]{7}$/.test(product.cest)) blockers.add("CEST ausente ou fora do formato de sete dígitos. O motor não presume dispensa.");
  if (!product.gtin || !validGtin(product.gtin)) blockers.add("GTIN/EAN ausente, em formato inválido ou com dígito verificador incorreto.");

  const archiveById = new Map(archive.map((row) => [row.id, row]));
  const documentById = new Map(documents.map((row) => [row.id, row]));
  const revocations = new Map<string, Archive[]>();
  for (const row of archive) {
    if (row.event !== "revogacao" || !row.previous_id) continue;
    const previous = archiveById.get(row.previous_id);
    if (!previous || !sameSeries(row, previous)) continue;
    const linked = revocations.get(previous.id) ?? [];
    linked.push(row);
    revocations.set(previous.id, linked);
  }

  const applicableRules = rules.filter((row) => within(on, row.valid_from, row.valid_to)).map((row) => ({
    row, scope: scopeSchema.safeParse(row.scope), outputs: outputsSchema.safeParse(row.outputs),
  }));
  const candidates: Candidate[] = [];
  const decisions: Decision[] = [];
  const subjects = contexts.length ? contexts : [null];

  for (const context of subjects) {
    const contextId = context?.id ?? null;
    const label = contextId ? `Contexto ${contextId}` : "Cadastro geral";
    const groups = new Map<string, { evidence: Evidence; outputs: Record<string, Scalar> }[]>();
    const current = (path: string) => {
      const [area, field, leaf] = path.split(".");
      if (area === "empresa") return own(company, field);
      if (area === "produto") return field === "fiscal" ? own(product.fiscal, leaf) : own(product, field);
      return field === "fiscal" && leaf !== undefined ? own(context?.fiscal, leaf) : own(context?.context, field);
    };

    for (const { row, scope, outputs } of applicableRules) {
      const ruleLabel = `${row.code} v${row.version}`;
      if (!scope.success) {
        blockers.add(`${ruleLabel}: parâmetros inválidos ou incompatíveis com o contrato do motor.`);
        continue;
      }
      const params = scope.data;
      const applies = match(params.when, current);
      const exceptions = params.exceptWhen.map((clause) => match(clause, current));
      if (applies === false || exceptions.includes(true)) continue;

      const publication = archiveById.get(params.archiveVersionId);
      const document = row.document_id ? documentById.get(row.document_id) : undefined;
      if (!row.approved_by || row.approved_by === row.created_by || !row.approved_at || !row.justification.trim() ||
        !verifiedPublication(publication, document)) {
        blockers.add(`${ruleLabel}: falta aprovação independente, justificativa ou publicação revisada correspondente.`);
        continue;
      }
      if (!within(on, publication.valid_from, publication.valid_to)) continue;
      const linked = revocations.get(publication.id) ?? [];
      if (linked.length > 1 || linked.some((event) => event.valid_from < publication.valid_from || event.valid_to !== null)) {
        blockers.add(`${ruleLabel}: histórico de revogação inconsistente.`);
        continue;
      }
      const revocation = linked[0];
      if (revocation && on >= revocation.valid_from) continue;
      if (row.status === "revogada" && !revocation) {
        blockers.add(`${ruleLabel}: regra revogada sem ato arquivado que determine a data de efeito.`);
        continue;
      }
      if (applies === undefined || exceptions.includes(undefined)) {
        blockers.add(`${label} · ${ruleLabel}: faltam dados para confirmar o escopo ou suas exceções.`);
        continue;
      }
      if (!outputs.success || !row.tax.trim()) {
        blockers.add(`${ruleLabel}: tributo ou resultados parametrizados inválidos.`);
        continue;
      }

      const ends = [row.valid_to, publication.valid_to].filter((end): end is string => end !== null).sort();
      const evidence: Evidence = {
        ruleId: row.id, code: row.code, version: row.version, tax: row.tax, priority: params.priority,
        archiveId: publication.id, series: publication.series, archiveVersion: publication.version,
        documentUrl: publication.document_url, legalReference: publication.legal_reference, sha256: publication.sha256,
        justification: row.justification, approvedAt: row.approved_at,
        validFrom: row.valid_from > publication.valid_from ? row.valid_from : publication.valid_from,
        validTo: ends[0] ?? null,
        revocation: revocation ? { id: revocation.id, effectiveFrom: revocation.valid_from,
          legalReference: revocation.legal_reference, documentUrl: revocation.document_url, sha256: revocation.sha256 } : null,
      };
      const group = groups.get(row.tax) ?? [];
      group.push({ evidence, outputs: outputs.data });
      groups.set(row.tax, group);
    }

    const fields = new Map<string, Decision>();
    for (const [tax, group] of groups) {
      const counts = new Map<string, number>();
      for (const { evidence } of group) counts.set(evidence.code, (counts.get(evidence.code) ?? 0) + 1);
      const overlapping = [...counts].some(([, count]) => count > 1);
      const highest = Math.max(...group.map(({ evidence }) => evidence.priority));
      const top = group.filter(({ evidence }) => evidence.priority === highest);
      const winner = overlapping || top.length !== 1 ? undefined : top[0];
      for (const item of group) candidates.push({ contextId, evidence: item.evidence, selected: item === winner });
      if (overlapping) blockers.add(`${label} · ${tax}: versões sobrepostas do mesmo código.`);
      if (top.length !== 1) blockers.add(`${label} · ${tax}: empate na maior prioridade.`);
      if (!winner) continue;
      for (const [field, expected] of Object.entries(winner.outputs)) {
        const existing = fields.get(field);
        if (existing) {
          if (existing.expected !== expected) blockers.add(`${label} · ${field}: tributos selecionados indicam valores incompatíveis.`);
          else existing.evidence.push(winner.evidence);
          continue;
        }
        const value = current(field);
        if (!available(value)) blockers.add(`${label} · ${field}: não há valor cadastrado comparável.`);
        fields.set(field, { contextId, field, current: available(value) ? value : null, expected, evidence: [winner.evidence] });
      }
    }
    decisions.push(...fields.values());
  }

  const general = new Map<string, Decision[]>();
  for (const item of decisions) {
    if (!item.field.startsWith("produto.")) continue;
    const field = general.get(item.field) ?? [];
    field.push(item);
    general.set(item.field, field);
  }
  for (const [field, items] of general) {
    const firstExpected = items[0]?.expected;
    if (items.some((item) => item.expected !== firstExpected) ||
      (items.some((item) => item.expected !== item.current) && items.length !== subjects.length)) {
      blockers.add(`${field}: não há consenso entre todos os contextos para alterar o cadastro geral.`);
    }
  }

  const differences = decisions.filter((item) => item.current !== item.expected);
  const status = blockers.size ? "bloqueada" : !decisions.length ? "sem_regra" : differences.length ? "divergente" : "sem_diferenca";
  return { companyId: company.id, productId: product.id, on, status, blockers: [...blockers], candidates, decisions, differences } as const;
}

export function createClassificationDraft(subject: FiscalSubject, result: ReturnType<typeof evaluateClassification>, today: string) {
  if (result.status !== "divergente" || result.on !== date.parse(today) ||
    subject.product.id !== result.productId || subject.product.company_id !== result.companyId) return null;
  return {
    schemaVersion: 1, type: "minuta_para_revisao", executable: false, referenceDate: result.on,
    companyId: result.companyId, productId: result.productId, productSyncedAt: subject.product.synced_at,
    contexts: subject.contexts.map(({ id, synced_at }) => ({ id, syncedAt: synced_at })),
    differences: result.differences,
  };
}

export function compareFiscalDates(base: ReturnType<typeof evaluateClassification>, future: ReturnType<typeof evaluateClassification>) {
  const fields = new Map<string, { before?: Decision; after?: Decision }>();
  const keyOf = (item: Decision) => JSON.stringify([item.contextId, item.field]);
  for (const item of base.decisions) fields.set(keyOf(item), { before: item });
  for (const item of future.decisions) {
    const key = keyOf(item);
    fields.set(key, { ...fields.get(key), after: item });
  }
  return [...fields.values()].filter(({ before, after }) => before?.expected !== after?.expected);
}

export function archiveImpact(catalog: FiscalCatalog, subject: FiscalSubject, event: Archive) {
  const previous = catalog.archive.find((row) => row.id === event.previous_id && sameSeries(row, event) && row.event === "publicacao");
  if (!previous || previous.valid_from >= event.valid_from) return "sem_recorte";
  const linked = new Set(catalog.rules.flatMap((rule) => {
    const scope = scopeSchema.safeParse(rule.scope);
    return scope.success ? [scope.data.archiveVersionId] : [];
  }));
  if (!linked.has(previous.id) || (event.event === "publicacao" && !linked.has(event.id))) return "sem_mapeamento";
  const beforeDay = new Date(`${event.valid_from}T00:00:00Z`);
  beforeDay.setUTCDate(beforeDay.getUTCDate() - 1);
  const before = evaluateClassification(catalog, subject, beforeDay.toISOString().slice(0, 10));
  const after = evaluateClassification(catalog, subject, event.valid_from);
  if (before.status === "bloqueada" || after.status === "bloqueada") return "indeterminado";
  const affected = compareFiscalDates(before, after).some((change) =>
    change.before?.evidence.some((item) => item.archiveId === previous.id) ||
    change.after?.evidence.some((item) => item.archiveId === event.id));
  return affected ? "possivel_impacto" : "sem_diferenca";
}
