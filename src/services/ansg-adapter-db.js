import { AnsgError, ansgSourceFailure, fingerprintAnsgMapping, readAnsgBatch } from "./ansg-adapter.js";

// Migração própria no banco do aplicativo. A role de execução não recebe grants nas tabelas públicas.
const install = `
  create schema if not exists fiscal_ansg;
  revoke all on schema fiscal_ansg from public;
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'fiscal_ansg_worker') then
      create role fiscal_ansg_worker nologin;
    end if;
  end $$;
  grant usage on schema fiscal_ansg to fiscal_ansg_worker;

  create table if not exists fiscal_ansg.bindings (
    connector_id uuid primary key references public.connectors(id),
    company_id uuid not null references public.companies(id),
    worker_login name not null unique,
    stream_hash text not null check (stream_hash ~ '^[a-f0-9]{64}$'),
    mapping_hash text not null check (mapping_hash ~ '^[a-f0-9]{64}$'),
    schema_hash text not null check (schema_hash ~ '^[a-f0-9]{64}$'),
    active boolean not null default false,
    revision bigint not null default 0,
    checkpoint jsonb
  );
  revoke all on fiscal_ansg.bindings from public, fiscal_ansg_worker;

  create or replace function fiscal_ansg.read_state(_company uuid, _connector uuid, _mapping text, _stream text)
  returns jsonb language sql security definer set search_path = pg_catalog as $$
    select jsonb_build_object('signature', b.schema_hash, 'revision', b.revision::text, 'cursor', b.checkpoint)
    from fiscal_ansg.bindings b join public.connectors c on c.id = b.connector_id and c.company_id = b.company_id
    where b.company_id = _company and b.connector_id = _connector and b.worker_login = session_user
      and b.active and b.mapping_hash = _mapping and b.stream_hash = _stream and c.status <> 'revogado'
  $$;

  create or replace function fiscal_ansg.finish_batch(
    _company uuid, _connector uuid, _mapping text, _stream text, _signature text,
    _revision bigint, _checkpoint jsonb, _rows jsonb, _failure text
  ) returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
  declare
    binding fiscal_ansg.bindings%rowtype;
    product public.products%rowtype;
    item jsonb;
    product_key text;
    found_new integer := 0;
    changed_codes integer := 0;
    count_rows integer := 0;
    summary jsonb;
    stamp timestamptz := clock_timestamp();
  begin
    select b.* into binding from fiscal_ansg.bindings b
      where b.company_id = _company and b.connector_id = _connector and b.worker_login = session_user
        and b.active and b.mapping_hash = _mapping and b.stream_hash = _stream for update;
    if not found then raise exception using errcode = 'PZ001', message = 'Vínculo ANSG não autorizado'; end if;
    perform 1 from public.connectors c where c.id = _connector and c.company_id = _company
      and c.status <> 'revogado' for update;
    if not found then raise exception using errcode = 'PZ001', message = 'Conector ANSG não autorizado'; end if;
    if binding.revision is distinct from _revision or binding.schema_hash is distinct from _signature then
      raise exception using errcode = 'PZ002', message = 'Lote ANSG obsoleto';
    end if;

    if _failure is null then
      if jsonb_typeof(_rows) is distinct from 'array' or
          (_checkpoint is not null and (jsonb_typeof(_checkpoint) <> 'object' or octet_length(_checkpoint::text) > 60000)) then
        raise exception 'Lote ANSG inválido';
      end if;
      count_rows := jsonb_array_length(_rows);
      if count_rows > 200 then raise exception 'Lote ANSG excedeu o limite'; end if;
      for item in select value from jsonb_array_elements(_rows) loop
        if jsonb_typeof(item->'pk') is distinct from 'object' or item->'pk' = '{}'::jsonb or octet_length(item::text) > 50000 then
          raise exception 'Produto ANSG inválido';
        end if;
        product_key := 'ansg-v1:' || _connector::text || ':' || _stream || ':' ||
          encode(sha256(convert_to((item->'pk')::text, 'UTF8')), 'hex');
        select p.* into product from public.products p where p.company_id = _company and p.source_key = product_key for update;
        if not found then
          insert into public.products(company_id, source_key, source_pk, description, gtin, ncm, cest, origem, synced_at)
            values (_company, product_key, item->'pk', item->>'description', item->>'gtin', item->>'ncm', item->>'cest', item->>'origem', stamp);
          found_new := found_new + 1;
        elsif product.is_example or product.source_pk is distinct from item->'pk' then
          raise exception 'Identidade de produto ANSG incompatível';
        elsif row(product.description, product.gtin, product.ncm, product.cest, product.origem) is distinct from
              row(item->>'description', item->>'gtin', item->>'ncm', item->>'cest', item->>'origem') then
          if row(product.gtin, product.ncm, product.cest) is distinct from row(item->>'gtin', item->>'ncm', item->>'cest') then
            changed_codes := changed_codes + 1;
          end if;
          update public.products set description = item->>'description', gtin = item->>'gtin',
            ncm = item->>'ncm', cest = item->>'cest', origem = item->>'origem', synced_at = stamp
          where id = product.id and company_id = _company;
        end if;
      end loop;
      update fiscal_ansg.bindings set checkpoint = _checkpoint, revision = revision + 1 where connector_id = _connector;
      summary := jsonb_build_object('adapter', 'ansg-v1', 'new', found_new, 'changed', changed_codes,
        'cycle_complete', _checkpoint is null);
      update public.connectors set status = 'online', last_heartbeat_at = stamp, last_diagnostic = summary
        where id = _connector and company_id = _company;
    else
      if _failure not in ('source_unavailable', 'source_query', 'schema_drift', 'mapping_invalid', 'invalid_data') then
        raise exception 'Código de falha ANSG inválido';
      end if;
      update fiscal_ansg.bindings set revision = revision + 1 where connector_id = _connector;
      summary := jsonb_build_object('adapter', 'ansg-v1', 'failure', _failure);
      update public.connectors set status = 'erro', write_enabled = false, last_diagnostic = summary
        where id = _connector and company_id = _company;
    end if;
    insert into public.sync_runs(company_id, connector_id, started_at, finished_at, rows_received, cursor, status)
      values (_company, _connector, stamp, clock_timestamp(), count_rows, summary,
        case when _failure is null then 'concluido' else 'falhou' end);
    return summary || jsonb_build_object('rows', count_rows);
  end $$;

  revoke all on function fiscal_ansg.read_state(uuid, uuid, text, text) from public;
  revoke all on function fiscal_ansg.finish_batch(uuid, uuid, text, text, text, bigint, jsonb, jsonb, text) from public;
  grant execute on function fiscal_ansg.read_state(uuid, uuid, text, text) to fiscal_ansg_worker;
  grant execute on function fiscal_ansg.finish_batch(uuid, uuid, text, text, text, bigint, jsonb, jsonb, text) to fiscal_ansg_worker;
`;

export async function migrateAnsgStore(sql) {
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(763794133, 4)`;
    const [check] = await tx`
      select to_regprocedure('auth.uid()') is not null and to_regclass('public.products') is not null
        and to_regclass('public.sync_runs') is not null and to_regclass('public.connectors') is not null as app_database`;
    if (!check.app_database) throw new AnsgError("not_app_database");
    await tx.unsafe(install).simple();
  });
}

export function createAnsgStore(sql) {
  return {
    async state(mapping, { mappingHash, streamHash }) {
      const [{ value }] = await sql`select fiscal_ansg.read_state(${mapping.companyId}, ${mapping.connectorId},
        ${mappingHash}, ${streamHash}) as value`;
      if (!value) throw new AnsgError("binding_denied");
      return value;
    },
    async finish(mapping, { mappingHash, streamHash }, state, batch, failure) {
      const [{ value }] = await sql`select fiscal_ansg.finish_batch(${mapping.companyId}, ${mapping.connectorId},
        ${mappingHash}, ${streamHash}, ${batch?.signature ?? state.signature}, ${state.revision}::bigint,
        ${batch?.nextCursor ? sql.json(batch.nextCursor) : null}, ${sql.json(batch?.rows ?? [])}, ${failure}) as value`;
      return value;
    },
  };
}

export async function syncAnsgBatch(store, source, mapping, endpoint, limit, read = readAnsgBatch) {
  const scope = fingerprintAnsgMapping(mapping, endpoint);
  const state = await store.state(mapping, scope);
  let batch;
  try {
    batch = await read(source, mapping, endpoint, { signature: state.signature, cursor: state.cursor, limit });
    if (batch.signature !== state.signature) throw new AnsgError("schema_drift");
  } catch (error) {
    const failure = ansgSourceFailure(error);
    return store.finish(mapping, scope, state, null, failure);
  }
  // O checkpoint e o espelho avançam juntos no banco local. Um erro do destino não vira erro da origem.
  return store.finish(mapping, scope, state, batch, null);
}
