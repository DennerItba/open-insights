import { archiveCategories, archiveMaxBytes } from "./fiscal-archive.js";

const schemaVersion = 1;
// Constant SQL only; no source, manifest, network or environment values are interpolated here.
const archiveMigration = `
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'fiscal_archive_worker') then
      create role fiscal_archive_worker nologin;
    end if;
  end $$;
  grant usage on schema public to fiscal_archive_worker;

  alter table public.source_alerts add column archive_dedupe_key text;
  alter table public.source_alerts add constraint source_alerts_archive_dedupe
    unique (company_id, source_id, archive_dedupe_key);

  create table public.fiscal_archive_versions (
    id uuid primary key default gen_random_uuid(),
    company_id uuid not null references public.companies(id) on delete restrict,
    source_id uuid not null references public.legal_sources(id) on delete restrict,
    legal_document_id uuid not null references public.legal_documents(id) on delete restrict,
    series text not null check (series ~ '^[a-z0-9][a-z0-9_-]{0,95}$'),
    category text not null check (category in (${archiveCategories.map((item) => `'${item}'`).join(",")})),
    version text not null,
    ordinal integer not null check (ordinal > 0),
    event text not null check (event in ('publicacao', 'revogacao')),
    change_kind text not null check (change_kind in ('nova', 'conteudo', 'metadados', 'revogacao')),
    previous_id uuid,
    valid_from date not null,
    valid_to date,
    legal_reference text not null,
    document_url text not null,
    media_type text not null,
    content bytea not null check (octet_length(content) between 1 and ${archiveMaxBytes}),
    sha256 text not null check (sha256 = encode(pg_catalog.sha256(content), 'hex')),
    verified_by uuid not null,
    verified_at timestamptz not null,
    manifest_sha256 text not null check (manifest_sha256 ~ '^[a-f0-9]{64}$'),
    review_key_sha256 text not null check (review_key_sha256 ~ '^[a-f0-9]{64}$'),
    review_manifest bytea not null check (octet_length(review_manifest) between 1 and 16384),
    review_signature bytea not null check (octet_length(review_signature) = 64),
    recorded_at timestamptz not null default now(),
    unique (company_id, source_id, series, version),
    unique (company_id, source_id, series, ordinal),
    unique (company_id, source_id, series, id),
    foreign key (company_id, source_id, series, previous_id)
      references public.fiscal_archive_versions(company_id, source_id, series, id) on delete restrict,
    check ((ordinal = 1) = (previous_id is null)),
    check (valid_to is null or valid_to >= valid_from),
    check ((event = 'revogacao') = (change_kind = 'revogacao')),
    check (event <> 'revogacao' or (previous_id is not null and valid_to is null))
  );
  create index fiscal_archive_versions_feed_idx on public.fiscal_archive_versions(company_id, recorded_at desc, id);
  create index fiscal_archive_versions_hash_idx on public.fiscal_archive_versions(company_id, source_id, sha256);
  alter table public.fiscal_archive_versions enable row level security;
  revoke all on public.fiscal_archive_versions from public, anon, authenticated, service_role;
  grant select (id, company_id, source_id, series, category, version, event, change_kind,
    valid_from, valid_to, legal_reference, document_url, sha256, previous_id, recorded_at)
    on public.fiscal_archive_versions to authenticated;
  create policy fiscal_archive_members_read on public.fiscal_archive_versions for select to authenticated
    using (company_id in (select public.user_company_ids()));
  grant select (id, company_id, source_id, legal_document_id, series, category, version, ordinal,
    event, valid_from, document_url, sha256, manifest_sha256),
    insert (company_id, source_id, legal_document_id, series, category, version, ordinal, event,
    change_kind, previous_id, valid_from, valid_to, legal_reference, document_url, media_type, content,
    sha256, verified_by, verified_at, manifest_sha256, review_key_sha256, review_manifest, review_signature)
    on public.fiscal_archive_versions to fiscal_archive_worker;
  create policy fiscal_archive_worker_read on public.fiscal_archive_versions for select to fiscal_archive_worker using (true);
  create policy fiscal_archive_worker_insert on public.fiscal_archive_versions for insert to fiscal_archive_worker
    with check (exists (
      select 1 from public.legal_documents d where d.id = fiscal_archive_versions.legal_document_id
        and d.company_id = fiscal_archive_versions.company_id and d.source_id = fiscal_archive_versions.source_id
        and d.url = fiscal_archive_versions.document_url and d.reference = fiscal_archive_versions.legal_reference
        and d.content_hash = fiscal_archive_versions.sha256 and not d.is_example
        and d.verified_by <> d.created_by and d.verified_by = fiscal_archive_versions.verified_by
        and d.verified_at = fiscal_archive_versions.verified_at
    ) and exists (
      select 1 from public.legal_sources s where s.id = fiscal_archive_versions.source_id
        and s.company_id = fiscal_archive_versions.company_id
    ));

  create table public.fiscal_archive_checks (
    source_id uuid primary key references public.legal_sources(id) on delete restrict,
    company_id uuid not null references public.companies(id) on delete restrict,
    url text not null,
    sha256 text check (sha256 ~ '^[a-f0-9]{64}$'),
    failure_open boolean not null,
    checked_at timestamptz not null default now()
  );
  alter table public.fiscal_archive_checks enable row level security;
  revoke all on public.fiscal_archive_checks from public, anon, authenticated, service_role;
  grant select, insert, update on public.fiscal_archive_checks to fiscal_archive_worker;
  create policy fiscal_archive_checks_worker on public.fiscal_archive_checks for all to fiscal_archive_worker
    using (true) with check (exists (
      select 1 from public.legal_sources s where s.id = fiscal_archive_checks.source_id
        and s.company_id = fiscal_archive_checks.company_id
    ));

  grant select (id, company_id, url, access_mode), update (last_checked_at, last_hash, last_status, availability)
    on public.legal_sources to fiscal_archive_worker;
  create policy fiscal_archive_sources_read on public.legal_sources for select to fiscal_archive_worker using (true);
  create policy fiscal_archive_sources_check on public.legal_sources for update to fiscal_archive_worker
    using (access_mode = 'monitor_url') with check (access_mode = 'monitor_url');
  grant select (id, company_id, source_id, url, reference, content_hash, is_example, verified_by, verified_at, created_by)
    on public.legal_documents to fiscal_archive_worker;
  create policy fiscal_archive_docs_read on public.legal_documents for select to fiscal_archive_worker
    using (not is_example and verified_by <> created_by and verified_at is not null);
  grant select (company_id, source_id, archive_dedupe_key), insert (company_id, source_id, kind, message, archive_dedupe_key)
    on public.source_alerts to fiscal_archive_worker;
  create policy fiscal_archive_alerts_read on public.source_alerts for select to fiscal_archive_worker
    using (archive_dedupe_key is not null);
  create policy fiscal_archive_alerts_insert on public.source_alerts for insert to fiscal_archive_worker
    with check (archive_dedupe_key is not null and kind in (
      'acervo_falha_sincronizacao', 'acervo_diferenca_detectada', 'acervo_publicacao_detectada',
      'acervo_publicacao_confirmada', 'acervo_versao_alterada', 'acervo_versao_registrada', 'acervo_revogacao_confirmada'
    ) and exists (
      select 1 from public.legal_sources s where s.id = source_alerts.source_id and s.company_id = source_alerts.company_id
    ));
`;

export async function migrateFiscalArchive(sql) {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended('wdtech:fiscal_archive:migration', 0))`;
    const [base] = await tx`select to_regclass('public.legal_sources') is not null
      and to_regclass('public.legal_documents') is not null and to_regclass('public.source_alerts') is not null
      and to_regprocedure('public.user_company_ids()') is not null as ready`;
    if (!base.ready) throw new Error("A conexão não aponta para o banco do aplicativo com as migrações fiscais aplicadas.");
    await tx`
      create table if not exists public.fiscal_archive_schema_migrations (
        version integer primary key, applied_at timestamptz not null default now()
      )
    `;
    await tx`revoke all on public.fiscal_archive_schema_migrations from public, anon, authenticated, service_role`;
    const [applied] = await tx`select version from public.fiscal_archive_schema_migrations where version = ${schemaVersion}`;
    if (applied) return false;
    await tx.unsafe(archiveMigration).simple();
    await tx`insert into public.fiscal_archive_schema_migrations (version) values (${schemaVersion})`;
    return true;
  });
}

export function createFiscalArchiveStore(sql) {
  return {
    withSource({ companyId, sourceId }, run) {
      return sql.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtextextended(${`wdtech:fiscal_archive:${sourceId}`}, 0))`;
        const [source] = await tx`
          select url, access_mode from public.legal_sources where id = ${sourceId} and company_id = ${companyId}
        `;
        if (!source) throw new Error("Fonte não cadastrada para a empresa informada.");
        const db = {
          async getCheck() {
            const [row] = await tx`
              select url, sha256, failure_open from public.fiscal_archive_checks
              where source_id = ${sourceId} and company_id = ${companyId}
            `;
            return row;
          },
          async saveCheck(check) {
            // If an operator changed the URL while the request was running, roll back the stale result and alert.
            const [updated] = await tx`
              update public.legal_sources set availability = ${check.availability}, last_checked_at = now(),
                last_status = ${check.status}, last_hash = ${check.sha256}
              where id = ${sourceId} and company_id = ${companyId} and access_mode = 'monitor_url'
                and url is not distinct from ${source.url}
              returning id
            `;
            if (!updated) throw new Error("A fonte foi alterada durante a verificação. Execute novamente.");
            await tx`
              insert into public.fiscal_archive_checks (source_id, company_id, url, sha256, failure_open)
              values (${sourceId}, ${companyId}, ${check.url}, ${check.sha256}, ${check.failed})
              on conflict (source_id) do update set url = excluded.url, sha256 = excluded.sha256,
                failure_open = excluded.failure_open, checked_at = now()
              where fiscal_archive_checks.company_id = excluded.company_id
            `;
          },
          async hasArchivedHash(url, hash) {
            const [row] = await tx`
              select id from public.fiscal_archive_versions where company_id = ${companyId}
                and source_id = ${sourceId} and document_url = ${url} and sha256 = ${hash} limit 1
            `;
            return Boolean(row);
          },
          async alert(key, kind, message) {
            await tx`
              insert into public.source_alerts (company_id, source_id, archive_dedupe_key, kind, message)
              values (${companyId}, ${sourceId}, ${key}, ${kind}, ${message})
              on conflict (company_id, source_id, archive_dedupe_key) do nothing
            `;
          },
          async findVersion(series, version) {
            const [row] = await tx`
              select id, manifest_sha256 from public.fiscal_archive_versions where company_id = ${companyId}
                and source_id = ${sourceId} and series = ${series} and version = ${version}
            `;
            return row;
          },
          async findHead(series) {
            const [row] = await tx`
              select id, version, ordinal, category, event, sha256, legal_document_id, valid_from::text as valid_from
              from public.fiscal_archive_versions where company_id = ${companyId}
                and source_id = ${sourceId} and series = ${series} order by ordinal desc limit 1
            `;
            return row;
          },
          async findLegalDocument(id) {
            const [row] = await tx`
              select url, reference, content_hash, is_example, verified_by, verified_at, created_by
              from public.legal_documents where id = ${id} and company_id = ${companyId} and source_id = ${sourceId}
            `;
            return row;
          },
          async insertVersion({ review, document, head, snapshot, change }) {
            const { manifest } = review;
            const [row] = await tx`
              insert into public.fiscal_archive_versions (company_id, source_id, legal_document_id, series,
                category, version, ordinal, event, change_kind, previous_id, valid_from, valid_to,
                legal_reference, document_url, media_type, content, sha256, verified_by, verified_at,
                manifest_sha256, review_key_sha256, review_manifest, review_signature)
              select ${companyId}, ${sourceId}, d.id, ${manifest.series}, ${manifest.category}, ${manifest.version},
                ${(head?.ordinal ?? 0) + 1}, ${manifest.event}, ${change}, ${head?.id ?? null}::uuid,
                ${manifest.validFrom}::date, ${manifest.validTo}::date, ${manifest.legalReference},
                ${manifest.documentUrl}, ${snapshot.mediaType}, ${snapshot.bytes}::bytea, ${snapshot.sha256},
                d.verified_by, d.verified_at, ${review.fingerprint}, ${review.keyFingerprint},
                ${review.bytes}::bytea, ${review.signature}::bytea
              from public.legal_documents d join public.legal_sources s on s.id = d.source_id and s.company_id = d.company_id
              where d.id = ${manifest.legalDocumentId} and d.company_id = ${companyId} and d.source_id = ${sourceId}
                and d.verified_by = ${document.verified_by} and s.url = ${source.url}
              returning id
            `;
            if (!row) throw new Error("A fonte ou a revisão foi alterada durante a importação.");
            return row.id;
          },
        };
        return run(db, source);
      });
    },
  };
}
