import { z } from "zod";

export type FiscalQueryBuilder = PromiseLike<{ data: unknown; error: unknown }> & {
  select: (columns: string) => FiscalQueryBuilder;
  eq: (column: string, value: string) => FiscalQueryBuilder;
  in: (column: string, values: string[]) => FiscalQueryBuilder;
  order: (column: string, options?: { ascending?: boolean; nullsFirst?: boolean }) => FiscalQueryBuilder;
  limit: (count: number) => FiscalQueryBuilder;
  range: (from: number, to: number) => FiscalQueryBuilder;
  abortSignal: (signal: AbortSignal) => FiscalQueryBuilder;
};

export type FiscalQueryClient = {
  from: (table: string) => FiscalQueryBuilder;
};

const id = z.string().uuid();
const company = z.object({ id, name: z.string() });
const companyRow = z.object({ id, company_id: company.shape.id });
const pageSize = 200;
export const fiscalFeedLimit = 8;

// Read model local validado em runtime por Zod.
export async function listFiscalCompanies(database: FiscalQueryClient, signal: AbortSignal) {
  const companies: z.infer<typeof company>[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await database
      .from("companies")
      .select("id,name")
      .order("name")
      .order("id")
      .range(offset, offset + pageSize - 1)
      .abortSignal(signal);
    if (error) throw new Error("Falha ao consultar empresas.");
    const page = company.array().parse(data);
    companies.push(...page);
    if (page.length < pageSize) return companies;
  }
}

function defineFeed<T extends z.ZodType<{ id: string; company_id: string }>>(definition: {
  table: string;
  columns: string;
  orderBy: string;
  schema: T;
  pendingOnly?: boolean;
}) {
  return async (database: FiscalQueryClient, companyId: string, signal: AbortSignal) => {
    const scope = id.parse(companyId);
    let query = database.from(definition.table).select(definition.columns).eq("company_id", scope);
    if (definition.pendingOnly) query = query.in("status", ["aberta", "em_proposta"]);

    const { data, error } = await query
      .order(definition.orderBy, { ascending: false, nullsFirst: false })
      .order("id")
      .limit(fiscalFeedLimit)
      .abortSignal(signal);
    if (error) throw new Error("Falha ao consultar dados fiscais.");

    // RLS is the authorization boundary. Reject any inconsistent response before rendering it.
    const rows = definition.schema.array().parse(data);
    if (rows.some((row) => row.company_id !== scope)) {
      throw new Error("Resposta fora do escopo da empresa.");
    }
    return rows;
  };
}

export const fiscalArchiveFeed = defineFeed({
  table: "fiscal_archive_versions",
  columns: "id,company_id,series,category,version,event,valid_from,valid_to,legal_reference,recorded_at",
  orderBy: "recorded_at",
  schema: companyRow.extend({
    series: z.string(),
    category: z.string(),
    version: z.string(),
    event: z.enum(["publicacao", "revogacao"]),
    valid_from: z.string().date(),
    valid_to: z.string().date().nullable(),
    legal_reference: z.string(),
    recorded_at: z.string(),
  }),
});

export const fiscalFeeds = {
  sources: defineFeed({
    table: "legal_sources",
    columns: "id,company_id,name,authority,availability,last_checked_at",
    orderBy: "last_checked_at",
    schema: companyRow.extend({
      name: z.string(),
      authority: z.string(),
      availability: z.enum(["nao_verificado", "disponivel", "indisponivel", "alterado"]),
      last_checked_at: z.string().nullable(),
    }),
  }),
  pending: defineFeed({
    table: "inconsistencies",
    columns: "id,company_id,logical_field,severity,status,message,detected_at",
    orderBy: "detected_at",
    pendingOnly: true,
    schema: companyRow.extend({
      logical_field: z.string(),
      severity: z.enum(["baixa", "media", "alta"]),
      status: z.enum(["aberta", "em_proposta"]),
      message: z.string(),
      detected_at: z.string(),
    }),
  }),
  alerts: defineFeed({
    table: "source_alerts",
    columns: "id,company_id,kind,message,created_at,acknowledged_at",
    orderBy: "created_at",
    schema: companyRow.extend({
      kind: z.string(),
      message: z.string(),
      created_at: z.string(),
      acknowledged_at: z.string().nullable(),
    }),
  }),
  connectors: defineFeed({
    table: "connectors",
    columns: "id,company_id,name,environment,status,last_heartbeat_at",
    orderBy: "last_heartbeat_at",
    schema: companyRow.extend({
      name: z.string(),
      environment: z.enum(["homologacao", "producao"]),
      status: z.enum(["aguardando", "online", "offline", "erro", "revogado"]),
      last_heartbeat_at: z.string().nullable(),
    }),
  }),
};
