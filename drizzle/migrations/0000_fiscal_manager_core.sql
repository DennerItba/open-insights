
create extension if not exists pgcrypto with schema extensions;

create type public.app_role as enum ('admin','analista','aprovador','auditor');

-- PROFILES
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  created_at timestamptz not null default now()
);
grant select, update on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'), new.email)
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- COMPANIES
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  cnpj text,
  uf char(2),
  regime text not null default 'normal' check (regime in ('simples','simples_excesso','normal','mei')),
  ansg_company_key text,
  production_writes_authorized_at timestamptz,
  production_writes_authorized_by uuid,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
grant select, insert, update on public.companies to authenticated;
grant all on public.companies to service_role;
alter table public.companies enable row level security;

-- USER ROLES (per company)
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  role public.app_role not null,
  created_at timestamptz not null default now(),
  unique (user_id, company_id, role)
);
create index user_roles_company_idx on public.user_roles(company_id);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;

create or replace function public.user_company_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct company_id from public.user_roles where user_id = auth.uid()
$$;
create or replace function public.has_company_role(_company uuid, _roles public.app_role[]) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and company_id = _company and role = any(_roles))
$$;
revoke execute on function public.user_company_ids() from public, anon;
revoke execute on function public.has_company_role(uuid, public.app_role[]) from public, anon;
grant execute on function public.user_company_ids() to authenticated, service_role;
grant execute on function public.has_company_role(uuid, public.app_role[]) to authenticated, service_role;

create policy "members read own roles and company roles" on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()) or company_id in (select public.user_company_ids()));

create policy "profiles readable by self and co-members" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or id in (select ur.user_id from public.user_roles ur where ur.company_id in (select public.user_company_ids())));
create policy "profiles self update" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "members read company" on public.companies for select to authenticated
  using (id in (select public.user_company_ids()));
create policy "admins update company" on public.companies for update to authenticated
  using (public.has_company_role(id, array['admin']::public.app_role[]))
  with check (public.has_company_role(id, array['admin']::public.app_role[]));
-- insert only through create_company()
revoke insert on public.companies from authenticated;
revoke update (production_writes_authorized_at, production_writes_authorized_by, created_by) on public.companies from authenticated;

-- CONNECTORS
create table public.connectors (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  environment text not null default 'homologacao' check (environment in ('homologacao','producao')),
  write_enabled boolean not null default false,
  token_hash text not null unique,
  token_prefix text not null,
  status text not null default 'aguardando' check (status in ('aguardando','online','offline','erro','revogado')),
  last_heartbeat_at timestamptz,
  agent_version text,
  host_info jsonb not null default '{}'::jsonb,
  last_diagnostic jsonb,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
create index connectors_company_idx on public.connectors(company_id);
grant select on public.connectors to authenticated;
grant all on public.connectors to service_role;
alter table public.connectors enable row level security;
create policy "members read connectors" on public.connectors for select to authenticated
  using (company_id in (select public.user_company_ids()));
revoke select (token_hash) on public.connectors from authenticated;

-- CONNECTOR JOBS (queue polled by agent)
create table public.connector_jobs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  connector_id uuid not null references public.connectors(id) on delete cascade,
  kind text not null check (kind in ('test_connection','discover_catalog','sync_products','execute_plan','revert_plan')),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pendente' check (status in ('pendente','em_execucao','concluido','falhou','cancelado')),
  result jsonb,
  error text,
  requested_by uuid,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  finished_at timestamptz
);
create index connector_jobs_conn_status_idx on public.connector_jobs(connector_id, status, created_at);
create index connector_jobs_company_idx on public.connector_jobs(company_id, created_at desc);
grant select on public.connector_jobs to authenticated;
grant all on public.connector_jobs to service_role;
alter table public.connector_jobs enable row level security;
create policy "members read jobs" on public.connector_jobs for select to authenticated
  using (company_id in (select public.user_company_ids()));

-- CATALOG SNAPSHOTS
create table public.catalog_snapshots (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  connector_id uuid not null references public.connectors(id) on delete cascade,
  catalog jsonb not null,
  captured_at timestamptz not null default now()
);
create index catalog_snapshots_company_idx on public.catalog_snapshots(company_id, captured_at desc);
create index catalog_snapshots_connector_idx on public.catalog_snapshots(connector_id);
grant select on public.catalog_snapshots to authenticated;
grant all on public.catalog_snapshots to service_role;
alter table public.catalog_snapshots enable row level security;
create policy "members read catalog" on public.catalog_snapshots for select to authenticated
  using (company_id in (select public.user_company_ids()));

-- FIELD MAPPINGS (allowlist)
create table public.field_mappings (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  entity text not null check (entity in ('produto','produto_tributacao')),
  logical_field text not null,
  table_schema text not null default 'public',
  table_name text not null,
  column_name text not null,
  pk_columns text[] not null,
  company_column text,
  context_columns jsonb not null default '{}'::jsonb,
  writable boolean not null default false,
  updated_at_column text,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (company_id, entity, logical_field)
);
grant select, insert, update, delete on public.field_mappings to authenticated;
grant all on public.field_mappings to service_role;
alter table public.field_mappings enable row level security;
create policy "members read mappings" on public.field_mappings for select to authenticated
  using (company_id in (select public.user_company_ids()));
create policy "admins insert mappings" on public.field_mappings for insert to authenticated
  with check (public.has_company_role(company_id, array['admin']::public.app_role[]));
create policy "admins update mappings" on public.field_mappings for update to authenticated
  using (public.has_company_role(company_id, array['admin']::public.app_role[]))
  with check (public.has_company_role(company_id, array['admin']::public.app_role[]));
create policy "admins delete mappings" on public.field_mappings for delete to authenticated
  using (public.has_company_role(company_id, array['admin']::public.app_role[]));

-- PRODUCTS (mirror, read-only for users)
create table public.products (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  source_key text not null,
  source_pk jsonb not null,
  description text,
  gtin text,
  ncm text,
  cest text,
  origem text,
  fiscal jsonb not null default '{}'::jsonb,
  is_example boolean not null default false,
  synced_at timestamptz not null default now(),
  unique (company_id, source_key)
);
create index products_company_ncm_idx on public.products(company_id, ncm);
grant select on public.products to authenticated;
grant all on public.products to service_role;
alter table public.products enable row level security;
create policy "members read products" on public.products for select to authenticated
  using (company_id in (select public.user_company_ids()));

create table public.product_tax_contexts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  source_key text not null,
  source_pk jsonb not null,
  context jsonb not null default '{}'::jsonb,
  fiscal jsonb not null default '{}'::jsonb,
  synced_at timestamptz not null default now(),
  unique (company_id, source_key)
);
create index ptc_product_idx on public.product_tax_contexts(product_id);
grant select on public.product_tax_contexts to authenticated;
grant all on public.product_tax_contexts to service_role;
alter table public.product_tax_contexts enable row level security;
create policy "members read contexts" on public.product_tax_contexts for select to authenticated
  using (company_id in (select public.user_company_ids()));

create table public.sync_runs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  connector_id uuid references public.connectors(id) on delete set null,
  job_id uuid references public.connector_jobs(id) on delete set null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  rows_received integer not null default 0,
  cursor jsonb,
  status text not null default 'em_execucao'
);
create index sync_runs_company_idx on public.sync_runs(company_id, started_at desc);
grant select on public.sync_runs to authenticated;
grant all on public.sync_runs to service_role;
alter table public.sync_runs enable row level security;
create policy "members read sync runs" on public.sync_runs for select to authenticated
  using (company_id in (select public.user_company_ids()));

-- LEGAL SOURCES
create table public.legal_sources (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  authority text not null,
  url text,
  access_mode text not null default 'manual' check (access_mode in ('monitor_url','manual')),
  availability text not null default 'nao_verificado' check (availability in ('nao_verificado','disponivel','indisponivel','alterado')),
  last_checked_at timestamptz,
  last_hash text,
  last_status integer,
  notes text,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
create index legal_sources_company_idx on public.legal_sources(company_id);
grant select, insert, update, delete on public.legal_sources to authenticated;
grant all on public.legal_sources to service_role;
alter table public.legal_sources enable row level security;
create policy "members read sources" on public.legal_sources for select to authenticated
  using (company_id in (select public.user_company_ids()));
create policy "analysts insert sources" on public.legal_sources for insert to authenticated
  with check (public.has_company_role(company_id, array['admin','analista']::public.app_role[]));
create policy "analysts update sources" on public.legal_sources for update to authenticated
  using (public.has_company_role(company_id, array['admin','analista']::public.app_role[]))
  with check (public.has_company_role(company_id, array['admin','analista']::public.app_role[]));
create policy "admins delete sources" on public.legal_sources for delete to authenticated
  using (public.has_company_role(company_id, array['admin']::public.app_role[]));

create table public.source_alerts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  source_id uuid not null references public.legal_sources(id) on delete cascade,
  kind text not null,
  message text not null,
  acknowledged_by uuid,
  acknowledged_at timestamptz,
  created_at timestamptz not null default now()
);
create index source_alerts_company_idx on public.source_alerts(company_id, created_at desc);
create index source_alerts_source_idx on public.source_alerts(source_id);
grant select, update on public.source_alerts to authenticated;
grant all on public.source_alerts to service_role;
alter table public.source_alerts enable row level security;
create policy "members read alerts" on public.source_alerts for select to authenticated
  using (company_id in (select public.user_company_ids()));
create policy "analysts ack alerts" on public.source_alerts for update to authenticated
  using (public.has_company_role(company_id, array['admin','analista']::public.app_role[]))
  with check (public.has_company_role(company_id, array['admin','analista']::public.app_role[]));

create table public.legal_documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  source_id uuid references public.legal_sources(id) on delete set null,
  title text not null,
  reference text not null,
  url text,
  published_at date,
  consulted_at timestamptz not null,
  content_excerpt text,
  content_hash text,
  is_example boolean not null default false,
  verified_by uuid,
  verified_at timestamptz,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
create index legal_documents_company_idx on public.legal_documents(company_id);
create index legal_documents_source_idx on public.legal_documents(source_id);
grant select, insert, update on public.legal_documents to authenticated;
grant all on public.legal_documents to service_role;
alter table public.legal_documents enable row level security;
create policy "members read docs" on public.legal_documents for select to authenticated
  using (company_id in (select public.user_company_ids()));
create policy "analysts insert docs" on public.legal_documents for insert to authenticated
  with check (public.has_company_role(company_id, array['admin','analista']::public.app_role[]) and verified_by is null);
create policy "analysts update docs" on public.legal_documents for update to authenticated
  using (public.has_company_role(company_id, array['admin','analista']::public.app_role[]))
  with check (public.has_company_role(company_id, array['admin','analista']::public.app_role[]));
revoke update (verified_by, verified_at, is_example, company_id) on public.legal_documents from authenticated;

-- TAX RULES
create table public.tax_rules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  code text not null,
  version integer not null default 1,
  title text not null,
  tax text not null,
  scope jsonb not null default '{}'::jsonb,
  outputs jsonb not null default '{}'::jsonb,
  valid_from date not null,
  valid_to date,
  document_id uuid references public.legal_documents(id) on delete restrict,
  consulted_at timestamptz,
  justification text not null,
  status text not null default 'rascunho' check (status in ('rascunho','aprovada','revogada')),
  is_example boolean not null default false,
  created_by uuid not null default auth.uid(),
  approved_by uuid,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (company_id, code, version),
  check (valid_to is null or valid_to >= valid_from)
);
create index tax_rules_company_idx on public.tax_rules(company_id, status);
create index tax_rules_document_idx on public.tax_rules(document_id);
grant select, insert, update on public.tax_rules to authenticated;
grant all on public.tax_rules to service_role;
alter table public.tax_rules enable row level security;
create policy "members read rules" on public.tax_rules for select to authenticated
  using (company_id in (select public.user_company_ids()));
create policy "analysts insert rules" on public.tax_rules for insert to authenticated
  with check (public.has_company_role(company_id, array['admin','analista']::public.app_role[]) and status = 'rascunho' and approved_by is null);
create policy "analysts update draft rules" on public.tax_rules for update to authenticated
  using (status = 'rascunho' and public.has_company_role(company_id, array['admin','analista']::public.app_role[]))
  with check (status = 'rascunho' and public.has_company_role(company_id, array['admin','analista']::public.app_role[]));
revoke update (status, approved_by, approved_at, is_example, company_id, created_by) on public.tax_rules from authenticated;

-- INCONSISTENCIES
create table public.inconsistencies (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  context_id uuid references public.product_tax_contexts(id) on delete cascade,
  rule_id uuid references public.tax_rules(id) on delete set null,
  logical_field text not null,
  current_value text,
  expected_value text,
  severity text not null default 'media' check (severity in ('baixa','media','alta')),
  message text not null,
  status text not null default 'aberta' check (status in ('aberta','em_proposta','resolvida','ignorada')),
  detected_at timestamptz not null default now()
);
create index inconsistencies_company_idx on public.inconsistencies(company_id, status);
create index inconsistencies_product_idx on public.inconsistencies(product_id);
create index inconsistencies_rule_idx on public.inconsistencies(rule_id);
create index inconsistencies_context_idx on public.inconsistencies(context_id);
grant select on public.inconsistencies to authenticated;
grant all on public.inconsistencies to service_role;
alter table public.inconsistencies enable row level security;
create policy "members read inconsistencies" on public.inconsistencies for select to authenticated
  using (company_id in (select public.user_company_ids()));

-- PROPOSALS
create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  title text not null,
  reason text not null,
  status text not null default 'rascunho' check (status in ('rascunho','enviada','aprovada','rejeitada','executando','executada','falhou','revertendo','revertida','reversao_parcial')),
  created_by uuid not null default auth.uid(),
  submitted_at timestamptz,
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now()
);
create index proposals_company_idx on public.proposals(company_id, created_at desc);
grant select, insert on public.proposals to authenticated;
grant update (title, reason) on public.proposals to authenticated;
grant all on public.proposals to service_role;
alter table public.proposals enable row level security;
create policy "members read proposals" on public.proposals for select to authenticated
  using (company_id in (select public.user_company_ids()));
create policy "analysts create proposals" on public.proposals for insert to authenticated
  with check (public.has_company_role(company_id, array['admin','analista']::public.app_role[]) and status = 'rascunho' and created_by = (select auth.uid()));
create policy "authors edit draft proposals" on public.proposals for update to authenticated
  using (status = 'rascunho' and created_by = (select auth.uid()))
  with check (status = 'rascunho' and created_by = (select auth.uid()));

create table public.proposal_items (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  context_id uuid references public.product_tax_contexts(id) on delete restrict,
  inconsistency_id uuid references public.inconsistencies(id) on delete set null,
  rule_id uuid references public.tax_rules(id) on delete set null,
  entity text not null default 'produto',
  logical_field text not null,
  old_value text,
  new_value text,
  backup_value text,
  backup_captured_at timestamptz,
  status text not null default 'pendente' check (status in ('pendente','aplicado','conflito','erro','revertido','conflito_reversao','ignorado')),
  result_message text,
  unique (proposal_id, product_id, context_id, logical_field)
);
create index proposal_items_proposal_idx on public.proposal_items(proposal_id);
create index proposal_items_company_idx on public.proposal_items(company_id);
create index proposal_items_product_idx on public.proposal_items(product_id);
create index proposal_items_context_idx on public.proposal_items(context_id);
create index proposal_items_inc_idx on public.proposal_items(inconsistency_id);
create index proposal_items_rule_idx on public.proposal_items(rule_id);
grant select, insert, delete on public.proposal_items to authenticated;
grant all on public.proposal_items to service_role;
alter table public.proposal_items enable row level security;
create policy "members read items" on public.proposal_items for select to authenticated
  using (company_id in (select public.user_company_ids()));
create policy "authors add items to draft" on public.proposal_items for insert to authenticated
  with check (status = 'pendente' and backup_value is null and exists (select 1 from public.proposals p where p.id = proposal_id and p.company_id = proposal_items.company_id and p.status = 'rascunho' and p.created_by = (select auth.uid())));
create policy "authors remove items from draft" on public.proposal_items for delete to authenticated
  using (exists (select 1 from public.proposals p where p.id = proposal_id and p.status = 'rascunho' and p.created_by = (select auth.uid())));

-- EXECUTIONS
create table public.executions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  proposal_id uuid not null references public.proposals(id) on delete restrict,
  connector_id uuid not null references public.connectors(id) on delete restrict,
  job_id uuid references public.connector_jobs(id) on delete set null,
  kind text not null check (kind in ('aplicar','reverter')),
  idempotency_key text not null unique,
  status text not null default 'pendente' check (status in ('pendente','em_execucao','concluida','falhou','parcial')),
  environment text not null,
  batch_size integer not null,
  plan jsonb not null,
  summary jsonb,
  error text,
  requested_by uuid not null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index executions_company_idx on public.executions(company_id, created_at desc);
create index executions_proposal_idx on public.executions(proposal_id);
create index executions_connector_idx on public.executions(connector_id);
create index executions_job_idx on public.executions(job_id);
grant select on public.executions to authenticated;
grant all on public.executions to service_role;
alter table public.executions enable row level security;
create policy "members read executions" on public.executions for select to authenticated
  using (company_id in (select public.user_company_ids()));

-- AUDIT LOG (immutable)
create table public.audit_log (
  id bigint generated always as identity primary key,
  company_id uuid,
  user_id uuid,
  actor text not null default 'usuario',
  action text not null,
  entity text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_company_idx on public.audit_log(company_id, created_at desc);
grant select on public.audit_log to authenticated;
grant select, insert on public.audit_log to service_role;
alter table public.audit_log enable row level security;
create policy "members read audit" on public.audit_log for select to authenticated
  using (company_id in (select public.user_company_ids()));

create or replace function public.audit_log_immutable() returns trigger language plpgsql as $$
begin raise exception 'audit_log é imutável'; end $$;
create trigger audit_log_no_update before update or delete on public.audit_log
  for each row execute function public.audit_log_immutable();

create or replace function public.audit_row_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare r jsonb; o jsonb; cid uuid;
begin
  r := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  o := case when tg_op = 'UPDATE' then to_jsonb(old) else null end;
  r := r - 'token_hash'; o := o - 'token_hash';
  cid := coalesce((r->>'company_id')::uuid, case when tg_table_name = 'companies' then (r->>'id')::uuid end);
  insert into public.audit_log(company_id, user_id, actor, action, entity, entity_id, details)
  values (cid, auth.uid(), case when auth.uid() is null then 'sistema' else 'usuario' end,
          lower(tg_op), tg_table_name, r->>'id',
          jsonb_build_object('new', case when tg_op='DELETE' then null else r end, 'old', o));
  return null;
end $$;
revoke execute on function public.audit_row_change() from public, anon, authenticated;

do $$ declare t text; begin
  foreach t in array array['companies','user_roles','connectors','field_mappings','legal_sources','legal_documents','tax_rules','proposals','proposal_items','executions'] loop
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$s for each row execute function public.audit_row_change()', t);
  end loop;
end $$;

-- RPCs
create or replace function public.create_company(_name text, _cnpj text, _uf text, _regime text) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'não autenticado'; end if;
  insert into public.companies(name, cnpj, uf, regime, created_by) values (_name, _cnpj, upper(_uf), _regime, auth.uid()) returning id into cid;
  insert into public.user_roles(user_id, company_id, role) values (auth.uid(), cid, 'admin');
  return cid;
end $$;

create or replace function public.set_member_role(_company uuid, _email text, _role public.app_role, _grant boolean) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if not public.has_company_role(_company, array['admin']::public.app_role[]) then raise exception 'apenas administradores'; end if;
  select id into uid from public.profiles where lower(email) = lower(_email);
  if uid is null then raise exception 'usuário não encontrado: ele precisa criar a conta primeiro'; end if;
  if _grant then
    insert into public.user_roles(user_id, company_id, role) values (uid, _company, _role) on conflict do nothing;
  else
    if uid = auth.uid() and _role = 'admin' then raise exception 'você não pode remover seu próprio papel de administrador'; end if;
    delete from public.user_roles where user_id = uid and company_id = _company and role = _role;
  end if;
end $$;

create or replace function public.create_connector(_company uuid, _name text, _environment text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare tok text; cid uuid;
begin
  if not public.has_company_role(_company, array['admin']::public.app_role[]) then raise exception 'apenas administradores'; end if;
  if _environment not in ('homologacao','producao') then raise exception 'ambiente inválido'; end if;
  tok := 'wdt_' || encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.connectors(company_id, name, environment, token_hash, token_prefix, created_by)
  values (_company, _name, _environment, encode(extensions.digest(tok, 'sha256'), 'hex'), left(tok, 12), auth.uid())
  returning id into cid;
  return jsonb_build_object('id', cid, 'token', tok);
end $$;

create or replace function public.revoke_connector(_connector uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c record;
begin
  select * into c from public.connectors where id = _connector;
  if c is null or not public.has_company_role(c.company_id, array['admin']::public.app_role[]) then raise exception 'apenas administradores'; end if;
  update public.connectors set status = 'revogado', write_enabled = false, token_hash = 'revoked_' || id::text where id = _connector;
end $$;

create or replace function public.set_connector_write(_connector uuid, _enabled boolean, _confirmation text) returns void
language plpgsql security definer set search_path = public as $$
declare c record; co record;
begin
  select * into c from public.connectors where id = _connector;
  if c is null or not public.has_company_role(c.company_id, array['admin']::public.app_role[]) then raise exception 'apenas administradores'; end if;
  if _enabled then
    if _confirmation <> 'HABILITAR ESCRITA' then raise exception 'confirmação inválida'; end if;
    if c.environment = 'producao' then
      select * into co from public.companies where id = c.company_id;
      if co.production_writes_authorized_at is null then raise exception 'escrita em produção exige autorização explícita da empresa'; end if;
    end if;
  end if;
  update public.connectors set write_enabled = _enabled where id = _connector;
end $$;

create or replace function public.authorize_production_writes(_company uuid, _confirmation text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_company_role(_company, array['admin']::public.app_role[]) then raise exception 'apenas administradores'; end if;
  if _confirmation <> 'AUTORIZO PRODUCAO' then raise exception 'confirmação inválida'; end if;
  if not exists (select 1 from public.executions e join public.connectors c on c.id = e.connector_id
                 where e.company_id = _company and c.environment = 'homologacao' and e.kind = 'aplicar' and e.status = 'concluida') then
    raise exception 'é necessária ao menos uma execução concluída em homologação antes de autorizar produção';
  end if;
  update public.companies set production_writes_authorized_at = now(), production_writes_authorized_by = auth.uid() where id = _company;
end $$;

create or replace function public.approve_rule(_rule uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select * into r from public.tax_rules where id = _rule;
  if r is null or not public.has_company_role(r.company_id, array['admin','aprovador']::public.app_role[]) then raise exception 'apenas aprovadores'; end if;
  if r.created_by = auth.uid() then raise exception 'quem criou a regra não pode aprová-la'; end if;
  if r.status <> 'rascunho' then raise exception 'regra não está em rascunho'; end if;
  if r.document_id is null and not r.is_example then raise exception 'regra sem documento legal de referência'; end if;
  update public.tax_rules set status = 'aprovada', approved_by = auth.uid(), approved_at = now() where id = _rule;
end $$;

create or replace function public.revoke_rule(_rule uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select * into r from public.tax_rules where id = _rule;
  if r is null or not public.has_company_role(r.company_id, array['admin','aprovador']::public.app_role[]) then raise exception 'apenas aprovadores'; end if;
  update public.tax_rules set status = 'revogada' where id = _rule;
end $$;

create or replace function public.verify_document(_doc uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d record;
begin
  select * into d from public.legal_documents where id = _doc;
  if d is null or not public.has_company_role(d.company_id, array['admin','aprovador']::public.app_role[]) then raise exception 'apenas aprovadores'; end if;
  if d.created_by = auth.uid() then raise exception 'quem cadastrou o documento não pode validá-lo'; end if;
  update public.legal_documents set verified_by = auth.uid(), verified_at = now() where id = _doc;
end $$;

create or replace function public.submit_proposal(_proposal uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p record;
begin
  select * into p from public.proposals where id = _proposal for update;
  if p is null or p.created_by <> auth.uid() then raise exception 'apenas o autor pode enviar'; end if;
  if p.status <> 'rascunho' then raise exception 'proposta não está em rascunho'; end if;
  if not exists (select 1 from public.proposal_items where proposal_id = _proposal) then raise exception 'proposta sem itens'; end if;
  update public.proposals set status = 'enviada', submitted_at = now() where id = _proposal;
end $$;

create or replace function public.decide_proposal(_proposal uuid, _approve boolean, _note text) returns void
language plpgsql security definer set search_path = public as $$
declare p record;
begin
  select * into p from public.proposals where id = _proposal for update;
  if p is null or not public.has_company_role(p.company_id, array['aprovador','admin']::public.app_role[]) then raise exception 'apenas aprovadores'; end if;
  if p.created_by = auth.uid() then raise exception 'segregação de funções: o autor não pode aprovar a própria proposta'; end if;
  if p.status <> 'enviada' then raise exception 'proposta não está aguardando aprovação'; end if;
  if coalesce(trim(_note), '') = '' then raise exception 'informe a justificativa da decisão'; end if;
  update public.proposals set status = case when _approve then 'aprovada' else 'rejeitada' end,
    decided_by = auth.uid(), decided_at = now(), decision_note = _note where id = _proposal;
  if not _approve then
    update public.inconsistencies set status = 'aberta' where id in (select inconsistency_id from public.proposal_items where proposal_id = _proposal);
  end if;
end $$;

do $$ declare f text; begin
  foreach f in array array['create_company(text,text,text,text)','set_member_role(uuid,text,public.app_role,boolean)','create_connector(uuid,text,text)','revoke_connector(uuid)','set_connector_write(uuid,boolean,text)','authorize_production_writes(uuid,text)','approve_rule(uuid)','revoke_rule(uuid)','verify_document(uuid)','submit_proposal(uuid)','decide_proposal(uuid,boolean,text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
