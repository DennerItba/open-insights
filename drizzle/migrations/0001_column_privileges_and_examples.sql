
revoke update on public.companies from authenticated;
grant update (name, cnpj, uf, regime, ansg_company_key) on public.companies to authenticated;

revoke select on public.connectors from authenticated;
grant select (id, company_id, name, environment, write_enabled, token_prefix, status, last_heartbeat_at, agent_version, host_info, last_diagnostic, created_by, created_at) on public.connectors to authenticated;

revoke update on public.legal_documents from authenticated;
grant update (title, reference, url, published_at, consulted_at, content_excerpt, content_hash, source_id) on public.legal_documents to authenticated;

revoke update on public.tax_rules from authenticated;
grant update (title, tax, scope, outputs, valid_from, valid_to, document_id, consulted_at, justification) on public.tax_rules to authenticated;

revoke update on public.source_alerts from authenticated;
grant update (acknowledged_by, acknowledged_at) on public.source_alerts to authenticated;

revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

create or replace function public.load_example_data(_company uuid) returns void
language plpgsql security definer set search_path = public as $$
declare doc uuid; src uuid;
begin
  if not public.has_company_role(_company, array['admin']::public.app_role[]) then raise exception 'apenas administradores'; end if;
  if exists (select 1 from public.products where company_id = _company and is_example) then return; end if;
  insert into public.legal_sources(company_id, name, authority, access_mode, notes, created_by)
    values (_company, 'EXEMPLO — fonte fictícia', 'Exemplo', 'manual', 'Dados de demonstração. Não é fonte oficial.', auth.uid()) returning id into src;
  insert into public.legal_documents(company_id, source_id, title, reference, consulted_at, content_excerpt, is_example, created_by)
    values (_company, src, 'EXEMPLO — documento fictício', 'EXEMPLO-0001', now(), 'Conteúdo fictício para demonstração do fluxo.', true, auth.uid()) returning id into doc;
  insert into public.products(company_id, source_key, source_pk, description, gtin, ncm, cest, origem, fiscal, is_example) values
    (_company, 'exemplo:1', '{"id":"EX1"}', 'EXEMPLO Produto A', '7890000000001', '00000000', null, '0', '{"pis_cst":"01","cofins_cst":"01"}', true),
    (_company, 'exemplo:2', '{"id":"EX2"}', 'EXEMPLO Produto B', null, '00000001', '0000000', '0', '{"pis_cst":"99","cofins_cst":"01"}', true),
    (_company, 'exemplo:3', '{"id":"EX3"}', 'EXEMPLO Produto C', '7890000000003', '00000002', null, '1', '{"pis_cst":"01","cofins_cst":"01"}', true);
  insert into public.tax_rules(company_id, code, version, title, tax, scope, outputs, valid_from, document_id, consulted_at, justification, status, is_example, created_by, approved_by, approved_at) values
    (_company, 'EX-PIS-01', 1, 'EXEMPLO — PIS/COFINS para NCM 0000*', 'PIS/COFINS', '{"ncm_prefix":"0000"}', '{"pis_cst":"01","cofins_cst":"01"}', '2024-01-01', doc, now(), 'Regra fictícia apenas para demonstrar o motor.', 'aprovada', true, auth.uid(), auth.uid(), now());
end $$;
revoke execute on function public.load_example_data(uuid) from public, anon;
grant execute on function public.load_example_data(uuid) to authenticated;
