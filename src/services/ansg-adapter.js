import { createHash } from "node:crypto";
import { z } from "zod";

const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const identifier = z.string().regex(/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/);
const schemaName = identifier.refine((value) => !/^(pg_|information_schema$)/i.test(value));
const keyTypes = new Set(["int2", "int4", "int8", "uuid", "text", "varchar"]);
const textTypes = new Set(["text", "varchar", "bpchar"]);
const keyLength = 1024;
const limits = { description: 2048, gtin: 64, ncm: 64, cest: 64, origem: 64 };
export const ansgBatchLimit = 200;
export const ansgFailureCodes = ["source_unavailable", "source_query", "schema_drift", "mapping_invalid", "invalid_data"];
export class AnsgError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

const mappingSchema = z.object({
  companyId: z.string().uuid().transform((value) => value.toLowerCase()),
  connectorId: z.string().uuid().transform((value) => value.toLowerCase()),
  schema: schemaName,
  table: identifier,
  primaryKey: z.array(identifier).min(1).max(6),
  tenantColumn: identifier,
  tenantValue: z.string().min(1).max(keyLength),
  fields: z.object({
    description: identifier, gtin: identifier, ncm: identifier, cest: identifier, origem: identifier.optional(),
  }).strict(),
}).strict();

export function parseAnsgMapping(input) {
  const parsed = mappingSchema.safeParse(input);
  if (!parsed.success) throw new AnsgError("mapping_invalid");
  const mapping = parsed.data;
  const fields = Object.values(mapping.fields);
  if (new Set(mapping.primaryKey).size !== mapping.primaryKey.length || new Set(fields).size !== fields.length ||
      fields.some((column) => column === mapping.tenantColumn || mapping.primaryKey.includes(column))) {
    throw new AnsgError("mapping_invalid");
  }
  return mapping;
}

// Somente os componentes públicos do endereço participam da aprovação. Nunca grave o DSN.
export function ansgEndpoint(value) {
  try {
    const url = new URL(value);
    const database = decodeURIComponent(url.pathname.slice(1));
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.username ||
        !/^(?:[a-z0-9.-]+|\[[a-f0-9:.]+\])$/i.test(url.hostname) ||
        !/^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,62}$/.test(database) || url.search || url.hash) {
      throw new Error();
    }
    return { host: url.hostname.toLowerCase(), port: Number(url.port || 5432), database };
  } catch {
    throw new AnsgError("connection_config");
  }
}

export function fingerprintAnsgMapping(mapping, endpoint) {
  const streamHash = hash([
    "ansg-stream-v1", endpoint.host, endpoint.port, endpoint.database, mapping.schema,
    mapping.table, mapping.tenantColumn, mapping.tenantValue, mapping.primaryKey,
  ]);
  const mappingHash = hash([
    "ansg-mapping-v1", mapping.companyId, mapping.connectorId, streamHash,
    Object.keys(limits).map((key) => [key, mapping.fields[key] ?? null]),
  ]);
  return { streamHash, mappingHash };
}

async function readTransaction(sql, operation) {
  return sql.begin(async (tx) => {
    await tx`set transaction isolation level repeatable read, read only`;
    await tx`set local search_path to pg_catalog`;
    await tx`set local lock_timeout to '1s'`;
    await tx`set local statement_timeout to '5s'`;
    return operation(tx);
  });
}

async function catalog(tx, schema, table = null) {
  // Lista somente relações comuns legíveis no schema indicado; não consulta o conteúdo das tabelas.
  return tx`
    select c.relname as name, c.oid::text as oid, c.relrowsecurity as rls,
      c.relforcerowsecurity as force_rls,
      coalesce((select json_agg(json_build_array(a.attname, n.nspname, t.typname, a.atttypmod,
          a.attnotnull, a.attidentity, a.attgenerated, a.attcollation::text,
          pg_get_expr(d.adbin, d.adrelid)) order by a.attnum)
        from pg_attribute a join pg_type t on t.oid = a.atttypid
        join pg_namespace n on n.oid = t.typnamespace
        left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped), '[]'::json) as columns,
      coalesce((select json_agg(a.attname order by k.position)
        from pg_constraint p cross join lateral unnest(p.conkey) with ordinality as k(attnum, position)
        join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
        where p.conrelid = c.oid and p.contype = 'p'), '[]'::json) as primary_key,
      coalesce((select json_agg(json_build_array(p.conname, pg_get_constraintdef(p.oid), p.convalidated)
        order by p.conname collate "C") from pg_constraint p where p.conrelid = c.oid), '[]'::json) as constraints,
      coalesce((select json_agg(json_build_array(i.relname, pg_get_indexdef(i.oid), x.indisvalid)
        order by i.relname collate "C") from pg_index x join pg_class i on i.oid = x.indexrelid
        where x.indrelid = c.oid), '[]'::json) as indexes,
      coalesce((select json_agg(json_build_array(p.polname, p.polcmd, p.polpermissive, p.polroles::text,
          pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)) order by p.polname collate "C")
        from pg_policy p where p.polrelid = c.oid), '[]'::json) as policies
    from pg_class c join pg_namespace s on s.oid = c.relnamespace
    where s.nspname = ${schema} and (${table}::text is null or c.relname = ${table})
      and c.relkind = 'r' and not c.relispartition and c.relpersistence = 'p'
      and not exists (select 1 from pg_inherits i where i.inhrelid = c.oid or i.inhparent = c.oid)
      and has_schema_privilege(s.oid, 'USAGE') and has_table_privilege(c.oid, 'SELECT')
    order by c.relname collate "C" limit 201`;
}

function schemaHash(schema, row) {
  return hash(["ansg-schema-v1", schema, row.name, row.oid, row.rls, row.force_rls,
    row.columns, row.primary_key, row.constraints, row.indexes, row.policies]);
}

const hints = {
  empresa: /^(empresa|filial|company|tenant)(?:_id|_codigo|_key)?$|^(?:id|cod|codigo)_(?:empresa|filial)$/i,
  gtin: /gtin|ean|cod(?:igo)?_?barras/i,
  ncm: /ncm/i, cest: /cest/i, description: /descri|^nome$/i, origem: /origem/i,
};

export async function discoverAnsg(sql, schema) {
  if (!schemaName.safeParse(schema).success) throw new AnsgError("mapping_invalid");
  return readTransaction(sql, async (tx) => {
    const rows = await catalog(tx, schema);
    return {
      truncated: rows.length > 200,
      tables: rows.slice(0, 200).map((row) => {
        const names = row.columns.map(([name]) => name);
        const candidates = Object.fromEntries(Object.entries(hints).map(([field, pattern]) =>
          [field, names.filter((name) => pattern.test(name))]));
        return {
          schema, table: row.name, signature: schemaHash(schema, row), primaryKey: row.primary_key,
          companyScope: candidates.empresa.length ? "possivelmente_compartilhada" : "indeterminado",
          candidates,
          columns: row.columns.map(([name, typeSchema, type, , notNull]) => ({ name, typeSchema, type, notNull })),
        };
      }),
    };
  });
}

function keyValue(value, type) {
  if (typeof value !== "string" || value.length > keyLength || value.includes("\0")) return false;
  if (type === "uuid") return /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
  if (type === "text" || type === "varchar") return true;
  if (!/^-?(?:0|[1-9][0-9]{0,18})$/.test(value)) return false;
  const bits = type === "int2" ? 16n : type === "int4" ? 32n : 64n;
  const bound = 1n << (bits - 1n);
  const number = BigInt(value);
  return number >= -bound && number < bound;
}

async function resource(tx, mapping, endpoint, expectedSignature) {
  const table = tx`${tx(mapping.schema)}.${tx(mapping.table)}`;
  // Impede DDL incompatível entre a assinatura e a leitura, sem bloquear DML normal do ERP.
  await tx`lock table only ${table} in access share mode`;
  const [{ database }] = await tx`select current_database() as database`;
  const [row] = await catalog(tx, mapping.schema, mapping.table);
  if (database !== endpoint.database || !row) throw new AnsgError(expectedSignature ? "schema_drift" : "mapping_invalid");
  const signature = schemaHash(mapping.schema, row);
  if (expectedSignature && signature !== expectedSignature) throw new AnsgError("schema_drift");
  const columns = new Map(row.columns.map((column) => [column[0], column]));
  const typeOf = (name) => {
    const column = columns.get(name);
    return column?.[1] === "pg_catalog" ? column[2] : undefined;
  };
  const tenantType = typeOf(mapping.tenantColumn);
  const pkTypes = mapping.primaryKey.map(typeOf);
  if (JSON.stringify(mapping.primaryKey) !== JSON.stringify(row.primary_key) ||
      pkTypes.some((type) => !keyTypes.has(type)) || !keyTypes.has(tenantType) ||
      !keyValue(mapping.tenantValue, tenantType) ||
      Object.values(mapping.fields).some((column) => !textTypes.has(typeOf(column)))) {
    throw new AnsgError("mapping_invalid");
  }
  return { table, signature, pkTypes, tenantType };
}

export async function validateAnsgMapping(sql, mapping, endpoint) {
  return readTransaction(sql, async (tx) => {
    const info = await resource(tx, mapping, endpoint);
    return { ...fingerprintAnsgMapping(mapping, endpoint), signature: info.signature };
  });
}

function typed(tx, value, type) {
  switch (type) {
    case "int2": return tx`${value}::int2`;
    case "int4": return tx`${value}::int4`;
    case "int8": return tx`${value}::int8`;
    case "uuid": return tx`${value}::uuid`;
    case "varchar": return tx`${value}::varchar`;
    case "text": return tx`${value}::text`;
    default: throw new AnsgError("mapping_invalid");
  }
}

function comma(tx, pieces) {
  return pieces.reduce((left, right) => tx`${left}, ${right}`);
}

export async function readAnsgBatch(sql, mapping, endpoint, { signature, cursor, limit }) {
  if (!Number.isInteger(limit) || limit < 1 || limit > ansgBatchLimit || !/^[a-f0-9]{64}$/.test(signature)) {
    throw new AnsgError("mapping_invalid");
  }
  return readTransaction(sql, async (tx) => {
    const { table, pkTypes, tenantType } = await resource(tx, mapping, endpoint, signature);
    const validKey = (values) => Array.isArray(values) && values.length === pkTypes.length &&
      values.every((value, index) => keyValue(value, pkTypes[index]));
    if (cursor !== null && (!validKey(cursor?.after) || !validKey(cursor?.until))) throw new AnsgError("invalid_data");
    const keys = mapping.primaryKey.map((column) => tx(column));
    const tuple = tx`(${comma(tx, keys)})`;
    const values = (key) => tx`(${comma(tx, key.map((value, index) => typed(tx, value, pkTypes[index])))})`;
    const keyJson = tx`json_build_array(${comma(tx, keys.map((column) => tx`left(${column}::text, ${keyLength + 1})`))})`;
    const scoped = tx`${tx(mapping.tenantColumn)} = ${typed(tx, mapping.tenantValue, tenantType)}`;
    const ascending = comma(tx, keys.map((column) => tx`${column} asc`));
    const descending = comma(tx, keys.map((column) => tx`${column} desc`));
    let until = cursor?.until;
    if (!until) {
      const [last] = await tx`select ${keyJson} as pk from only ${table} where ${scoped} order by ${descending} limit 1`;
      if (!last) return { signature, rows: [], nextCursor: null };
      until = last.pk;
      if (!validKey(until)) throw new AnsgError("invalid_data");
    }
    const fields = Object.entries(limits).map(([key, max]) => mapping.fields[key]
      ? tx`left(${tx(mapping.fields[key])}::text, ${max + 1}) as ${tx(key)}`
      : tx`null::text as ${tx(key)}`);
    const after = cursor ? tx`and ${tuple} > ${values(cursor.after)}` : tx``;
    const page = await tx`select ${keyJson} as pk, ${comma(tx, fields)} from only ${table}
      where ${scoped} ${after} and ${tuple} <= ${values(until)} order by ${ascending} limit ${limit + 1}`;
    const batch = page.slice(0, limit);
    const rows = batch.map(({ pk, ...product }) => {
      if (!validKey(pk) || Object.entries(limits).some(([field, max]) => product[field] !== null &&
          (typeof product[field] !== "string" || product[field].length > max))) throw new AnsgError("invalid_data");
      return { pk: Object.fromEntries(mapping.primaryKey.map((column, index) => [column, pk[index]])), ...product };
    });
    return { signature, rows, nextCursor: page.length > limit ? { after: batch.at(-1).pk, until } : null };
  });
}

export function ansgSourceFailure(error) {
  if (error instanceof AnsgError && ansgFailureCodes.includes(error.code)) return error.code;
  const code = typeof error?.code === "string" ? error.code : "";
  if (["42P01", "42703", "3F000", "42804"].includes(code)) return "schema_drift";
  if (!code || /^(08|28|57P0|E|CONNECT_TIMEOUT|CONNECTION_)/.test(code)) return "source_unavailable";
  return "source_query";
}
