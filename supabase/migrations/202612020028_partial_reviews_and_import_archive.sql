begin;

alter table public.report_imports add column archived_at timestamptz;
alter table public.report_imports add column archived_by uuid references auth.users(id) on delete restrict;

-- Canonical scope is byte-compatible with the array hashed by review.ts.
create function private.report_source_claim(p_issuer text,p_seller jsonb,p_currency text) returns text
language sql immutable set search_path='' as $$
 select encode(sha256(convert_to('['||to_jsonb(p_issuer)::text||',"shopee","seller-month",'||to_jsonb(p_seller->>'storeId')::text||','||to_jsonb(p_seller->>'referencePeriod')::text||','||to_jsonb(p_currency)::text||']','UTF8')),'hex');
$$;
revoke all on function private.report_source_claim(text,jsonb,text) from public,anon,authenticated,service_role;

create function private.report_prepared_rows(p_import uuid,p_environment text) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(row_number order by row_number),'[]'::jsonb) from (
 select distinct r.value#>'{location,row}' as row_number
 from public.report_imports i join public.companies c on c.id=i.company_id and c.tenant_id=i.tenant_id
 cross join lateral jsonb_array_elements(i.parsed_payload#>'{review,rows}') with ordinality r(value,n)
 join lateral jsonb_array_elements(i.parsed_payload->'reportedSellers') with ordinality s(value,n) on s.n=r.n
 where i.id=p_import and exists(select 1 from private.fiscal_source_reservations f join public.fiscal_operations o on o.id=f.operation_id
 where f.tenant_id=i.tenant_id and f.environment=p_environment and o.company_id=i.company_id and o.tenant_id=i.tenant_id
 and f.scope_sha256=private.report_source_claim(c.cnpj,s.value,r.value->>'currency'))
 ) covered;
$$;
revoke all on function private.report_prepared_rows(uuid,text) from public,anon,authenticated,service_role;

create function public.report_emission_context(p_import uuid,p_environment text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r public.report_imports;
begin
 if p_environment is null or p_environment not in ('homologation','production') then raise exception 'Invalid environment' using errcode='22023';end if;
 select i.* into r from public.report_imports i join public.tenants t on t.id=i.tenant_id where i.id=p_import and t.owner_user_id=auth.uid() and i.archived_at is null;
 if r.id is null then raise exception 'Import unavailable' using errcode='42501';end if;
 return jsonb_build_object('available',true,'preparedRows',private.report_prepared_rows(r.id,p_environment));
end $$;
revoke all on function public.report_emission_context(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.report_emission_context(uuid,text) to authenticated;

create function public.archive_report_import(p_actor uuid,p_import uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare r public.report_imports;
begin
 select i.* into r from public.report_imports i join public.tenants t on t.id=i.tenant_id where i.id=p_import and t.owner_user_id=p_actor;
 if r.id is null then raise exception 'Import unavailable' using errcode='42501';end if;
 perform 1 from public.companies where id=r.company_id and tenant_id=r.tenant_id for update;
 select * into r from public.report_imports where id=r.id for update;
 if r.archived_at is not null then return true;end if;
 update public.report_imports set archived_at=clock_timestamp(),archived_by=p_actor where id=r.id;
 update public.work_jobs set status='failed',last_error_code='import_archived',updated_at=clock_timestamp() where import_id=r.id and status='pending';
 insert into public.audit_events(tenant_id,company_id,actor_id,event,resource_id) values(r.tenant_id,r.company_id,p_actor,'report.archived',r.id);
 return true;
end $$;
revoke all on function public.archive_report_import(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.archive_report_import(uuid,uuid) to service_role;

-- Removing a saved import never removes fiscal evidence or resets a source reservation.
drop policy imports_owner on public.report_imports;
create policy imports_owner on public.report_imports for select to authenticated
 using(tenant_id=(select public.current_tenant_id()) and archived_at is null);

-- An explicit re-upload restores the same source identity instead of minting another one.
alter function public.register_report(uuid,uuid,text,text) rename to register_report_before_archive;
alter function public.register_report_before_archive(uuid,uuid,text,text) set schema private;
revoke all on function private.register_report_before_archive(uuid,uuid,text,text) from public,anon,authenticated,service_role;
create function public.register_report(p_actor uuid,p_company uuid,p_file_name text,p_source_base64 text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; restored uuid;
begin
 -- Same company-first lock order as preparation and archive.
 perform 1 from public.companies c join public.tenants t on t.id=c.tenant_id where c.id=p_company and t.owner_user_id=p_actor for update of c;
 result:=private.register_report_before_archive(p_actor,p_company,p_file_name,p_source_base64);
 update public.report_imports set archived_at=null,archived_by=null where id=(result->>'id')::uuid and archived_at is not null returning id into restored;
 if restored is not null then
  update public.work_jobs set status='pending',last_error_code=null where import_id=restored and status='failed' and last_error_code='import_archived';
  insert into public.audit_events(tenant_id,company_id,actor_id,event,resource_id) select tenant_id,company_id,p_actor,'report.restored',id from public.report_imports where id=restored;
 end if;
 return result;
end $$;
revoke all on function public.register_report(uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.register_report(uuid,uuid,text,text) to service_role;

create or replace function public.save_report_review(p_actor uuid,p_import uuid,p_profile uuid,p_expected_version integer,p_snapshot jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare report public.report_imports; company public.companies; profile public.company_fiscal_profiles;
  previous public.report_reviews; saved public.report_reviews; snapshot_hash text;
  rows_total integer; rows_distinct integer; claims_total integer; claims_distinct integer; monetary numeric;
begin
  select r.* into report from public.report_imports r join public.tenants t on t.id=r.tenant_id
    where r.id=p_import and t.owner_user_id=p_actor;
  if report.id is null then raise exception 'Import unavailable' using errcode='42501'; end if;
  select * into company from public.companies where id=report.company_id and tenant_id=report.tenant_id for update;
  select * into report from public.report_imports where id=report.id for update;
  select * into profile from public.company_fiscal_profiles where company_id=company.id and tenant_id=report.tenant_id order by version desc limit 1;
  if report.archived_at is not null then raise exception 'Import archived' using errcode='55000';end if;
  if profile.id is null or profile.id is distinct from p_profile or report.status <> 'parsed' then
    raise exception 'Current fiscal data unavailable' using errcode='40001';
  end if;
  if profile.configuration->>'simplesOption' is distinct from (case company.tax_regime when 'mei' then '2' else '3' end) then
    raise exception 'Company regime changed' using errcode='40001';
  end if;
  select * into previous from public.report_reviews where import_id=report.id order by version desc limit 1;
  if p_expected_version is null or p_expected_version <> coalesce(previous.version,0) then
    raise exception 'Review changed' using errcode='40001';
  end if;
  if p_snapshot is null or jsonb_typeof(p_snapshot) is distinct from 'object' or
    p_snapshot->>'contractVersion' is distinct from '1' or (p_snapshot->>'environment' is null or p_snapshot->>'environment' not in ('homologation','production')) or
    p_snapshot->>'companyId' is distinct from company.id::text or p_snapshot->>'issuerCnpj' is distinct from company.cnpj or
    p_snapshot->>'importId' is distinct from report.id::text or p_snapshot->>'fileSha256' is distinct from report.file_sha256 or
    p_snapshot->>'profileId' is distinct from profile.id::text or p_snapshot->>'profileSha256' is distinct from profile.configuration_sha256 or
    p_snapshot->>'profileVersion' is distinct from profile.version::text or p_snapshot->'sourceRows' is distinct from to_jsonb(report.row_count) or
    p_snapshot->>'currency' is distinct from 'BRL' or p_snapshot->'recipientRoleConfirmed' is distinct from 'true'::jsonb or
    jsonb_typeof(p_snapshot->'groups') is distinct from 'array' then
    raise exception 'Invalid review binding' using errcode='22023';
  end if;
  if p_snapshot->>'competenceDate' is null or not (p_snapshot->>'competenceDate' ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$') or
    p_snapshot->>'recipientChoice' is null or p_snapshot->>'recipientChoice' not in ('reported_sellers','single_recipient') or
    p_snapshot->>'grouping' is null or p_snapshot->>'grouping' not in ('per_row','same_recipient') or
    p_snapshot->>'commissionType' is null or length(p_snapshot->>'commissionType') not between 1 and 120 or
    p_snapshot->>'evidenceReference' is null or length(p_snapshot->>'evidenceReference') not between 3 and 500 then
    raise exception 'Review confirmation missing' using errcode='22023';
  end if;
  if (p_snapshot->>'competenceDate')::date < profile.valid_from or (p_snapshot->>'competenceDate')::date >= date '2027-01-01' then
    raise exception 'Fiscal profile outside competence' using errcode='22023';
  end if;
  if jsonb_array_length(p_snapshot->'groups') not between 1 and 500 or report.row_count not between 1 and 500 then
    raise exception 'Review limit' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(p_snapshot->'groups') g where
    jsonb_typeof(g->'sourceRows') is distinct from 'array' or jsonb_typeof(g->'sourceClaims') is distinct from 'array' or jsonb_typeof(g->'allocations') is distinct from 'array' or
    jsonb_typeof(g->'recipient') is distinct from 'object' or jsonb_typeof(g->'amount') is distinct from 'string' or
    not (g->>'amount' ~ '^(0|[1-9][0-9]{0,14})\.[0-9]{2}$')) then
    raise exception 'Invalid review group' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(p_snapshot->'groups') g where
    jsonb_array_length(g->'sourceRows') < 1 or jsonb_array_length(g->'sourceRows') <> jsonb_array_length(g->'sourceClaims') or
    jsonb_array_length(g->'sourceRows') <> jsonb_array_length(g->'allocations') or (g->>'amount')::numeric <= 0) then
    raise exception 'Invalid review group' using errcode='22023';
  end if;
  select count(*),count(distinct r.value) into rows_total,rows_distinct from jsonb_array_elements(p_snapshot->'groups') g
    cross join lateral jsonb_array_elements(g->'sourceRows') r;
  select count(*),count(distinct c.value) into claims_total,claims_distinct from jsonb_array_elements(p_snapshot->'groups') g
    cross join lateral jsonb_array_elements(g->'sourceClaims') c;
  if p_snapshot ? 'selectionVersion' then
    if p_snapshot->'selectionVersion' is distinct from '1'::jsonb or jsonb_typeof(p_snapshot->'deferredRows') is distinct from 'array' or jsonb_typeof(p_snapshot->'previouslyPreparedRows') is distinct from 'array' then
      raise exception 'Invalid partial selection' using errcode='22023';end if;
    if exists(select 1 from jsonb_array_elements((p_snapshot->'deferredRows')||(p_snapshot->'previouslyPreparedRows')) v where jsonb_typeof(v)<>'number' or v::text !~ '^[1-9][0-9]{0,8}$') or
      rows_total+jsonb_array_length(p_snapshot->'deferredRows')+jsonb_array_length(p_snapshot->'previouslyPreparedRows')<>report.row_count or
      (select count(distinct v) from (
        select r.value v from jsonb_array_elements(p_snapshot->'groups') g cross join lateral jsonb_array_elements(g->'sourceRows') r
        union all select value from jsonb_array_elements(p_snapshot->'deferredRows')
        union all select value from jsonb_array_elements(p_snapshot->'previouslyPreparedRows')
      ) coverage)<>report.row_count or
      exists(select v from (
        select r.value v from jsonb_array_elements(p_snapshot->'groups') g cross join lateral jsonb_array_elements(g->'sourceRows') r
        union all select value from jsonb_array_elements(p_snapshot->'deferredRows')
        union all select value from jsonb_array_elements(p_snapshot->'previouslyPreparedRows')
      ) coverage except select r#>'{location,row}' from jsonb_array_elements(report.parsed_payload#>'{review,rows}') r) then
      raise exception 'Partial coverage mismatch' using errcode='22023';end if;
    if p_snapshot->'previouslyPreparedRows' is distinct from private.report_prepared_rows(report.id,p_snapshot->>'environment') then
      raise exception 'Prepared selection changed' using errcode='40001';end if;
    if exists(select 1 from jsonb_array_elements(p_snapshot->'groups') g
      cross join lateral jsonb_array_elements(g->'sourceRows') with ordinality picked(value,n)
      join lateral jsonb_array_elements(report.parsed_payload#>'{review,rows}') with ordinality src(value,n) on src.value#>'{location,row}'=picked.value
      join lateral jsonb_array_elements(report.parsed_payload->'reportedSellers') with ordinality seller(value,n) on seller.n=src.n
      where g->'sourceClaims'->>((picked.n-1)::integer) is distinct from private.report_source_claim(company.cnpj,seller.value,src.value->>'currency')) then
      raise exception 'Partial scope mismatch' using errcode='22023';end if;
  elsif p_snapshot ? 'deferredRows' or p_snapshot ? 'previouslyPreparedRows' or rows_total<>report.row_count then
    raise exception 'Review coverage mismatch' using errcode='22023';
  end if;
  if rows_total<>rows_distinct or claims_total<>rows_total or claims_distinct<>rows_total or
    exists(select r.value from jsonb_array_elements(p_snapshot->'groups') g cross join lateral jsonb_array_elements(g->'sourceRows') r
      except select r#>'{location,row}' from jsonb_array_elements(report.parsed_payload#>'{review,rows}') r) or
    exists(select 1 from jsonb_array_elements(p_snapshot->'groups') g cross join lateral jsonb_array_elements(g->'sourceClaims') c
      where jsonb_typeof(c.value)<>'string' or not (c.value#>>'{}' ~ '^[0-9a-f]{64}$')) then
    raise exception 'Review coverage mismatch' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(report.parsed_payload#>'{review,rows}') r where
    r#>'{location,row}' in(select v from jsonb_array_elements(p_snapshot->'groups') g cross join lateral jsonb_array_elements(g->'sourceRows') v) and (r->>'currency' is distinct from 'BRL' or jsonb_typeof(r->'amount') is distinct from 'string' or
    not (r->>'amount' ~ '^(0|[1-9][0-9]{0,14})(\.[0-9]{1,2})?$'))) then
    raise exception 'Unsupported source amount' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(report.parsed_payload#>'{review,rows}') r where r#>'{location,row}' in(select v from jsonb_array_elements(p_snapshot->'groups') g cross join lateral jsonb_array_elements(g->'sourceRows') v) and (r->>'amount')::numeric <= 0) or
    exists(select 1 from jsonb_array_elements(p_snapshot->'groups') g where (g->>'amount')::numeric <>
      (select sum((r->>'amount')::numeric) from jsonb_array_elements(report.parsed_payload#>'{review,rows}') r
        where r#>'{location,row}' in (select value from jsonb_array_elements(g->'sourceRows')))) then
    raise exception 'Review does not preserve source amounts' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(p_snapshot->'groups') g cross join lateral jsonb_array_elements(g->'allocations') a where
    not (a->'row' in(select value from jsonb_array_elements(g->'sourceRows'))) or jsonb_typeof(a->'amount') is distinct from 'string' or
    not (a->>'amount' ~ '^(0|[1-9][0-9]{0,14})\.[0-9]{2}$') or
    (a ? 'foreignAmount' and (jsonb_typeof(a->'foreignAmount') is distinct from 'string' or not (a->>'foreignAmount' ~ '^(0|[1-9][0-9]{0,14})\.[0-9]{2}$'))) or
    (g ? 'foreignAmount') is distinct from (a ? 'foreignAmount')) or
    exists(select 1 from jsonb_array_elements(p_snapshot->'groups') g where
      (select count(distinct a->'row') from jsonb_array_elements(g->'allocations') a) <> jsonb_array_length(g->'sourceRows') or
      (g ? 'foreignAmount' and (jsonb_typeof(g->'foreignAmount') is distinct from 'string' or not (g->>'foreignAmount' ~ '^(0|[1-9][0-9]{0,14})\.[0-9]{2}$')))) then
    raise exception 'Invalid review allocations' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_array_elements(p_snapshot->'groups') g cross join lateral jsonb_array_elements(g->'allocations') a where
    (a->>'amount')::numeric <> (select (r->>'amount')::numeric from jsonb_array_elements(report.parsed_payload#>'{review,rows}') r where r#>'{location,row}'=a->'row') or
    (a ? 'foreignAmount' and (a->>'foreignAmount')::numeric <= 0)) or
    exists(select 1 from jsonb_array_elements(p_snapshot->'groups') g where g ? 'foreignAmount' and (g->>'foreignAmount')::numeric <>
      (select sum((a->>'foreignAmount')::numeric) from jsonb_array_elements(g->'allocations') a)) then
    raise exception 'Review allocation mismatch' using errcode='22023';
  end if;
  select sum((g->>'amount')::numeric) into monetary from jsonb_array_elements(p_snapshot->'groups') g;
  if p_snapshot->>'total' is null or not (p_snapshot->>'total' ~ '^(0|[1-9][0-9]{0,17})\.[0-9]{2}$') or (p_snapshot->>'total')::numeric <> monetary then
    raise exception 'Review total mismatch' using errcode='22023';
  end if;
  snapshot_hash := encode(sha256(convert_to(p_snapshot::text,'UTF8')),'hex');
  if previous.snapshot_sha256=snapshot_hash then
    return jsonb_build_object('id',previous.id,'version',previous.version,'sha256',snapshot_hash,'unchanged',true);
  end if;
  if not private.take_limit(report.tenant_id,'prepare_review',10) then raise exception 'Review operation limit' using errcode='P0001'; end if;
  insert into public.report_reviews(tenant_id,company_id,import_id,profile_id,version,snapshot,snapshot_sha256,created_by)
    values(report.tenant_id,company.id,report.id,profile.id,coalesce(previous.version,0)+1,p_snapshot,snapshot_hash,p_actor) returning * into saved;
  insert into public.audit_events(tenant_id,company_id,actor_id,event,resource_id)
    values(report.tenant_id,company.id,p_actor,'report_review.prepared',saved.id);
  return jsonb_build_object('id',saved.id,'version',saved.version,'sha256',snapshot_hash,'unchanged',false);
end $$;

create or replace function private.fiscal_operation_current(p_operation uuid) returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select (o.environment='homologation' or (o.environment='production' and private.production_company_ready(c.id) and ((b.origin='report' and exists(select 1 from private.production_batch_approvals a where a.batch_id=b.id and a.tenant_id=o.tenant_id and a.review_sha256=r.snapshot_sha256 and a.email_confirmed)) or (b.origin='standalone' and b.review_id is null and exists(select 1 from private.production_standalone_approvals a where a.batch_id=b.id and a.tenant_id=o.tenant_id and a.snapshot_sha256=b.snapshot_sha256 and a.confirmed_by=b.created_by))))) and c.cnpj=o.issuer_cnpj and p.configuration_sha256=o.profile_sha256 and
    p.configuration->>'simplesOption'=(case c.tax_regime when 'mei' then '2' else '3' end) and
    p.id=(select id from public.company_fiscal_profiles where company_id=c.id order by version desc limit 1) and
    (b.origin='standalone' or ((b.review_id=(select id from public.report_reviews where import_id=r.import_id order by version desc limit 1) or r.snapshot->'selectionVersion'='1'::jsonb) and
      exists(select 1 from public.review_confirmations where review_id=r.id and snapshot_sha256=r.snapshot_sha256)))
  from public.fiscal_operations o join public.companies c on c.id=o.company_id join public.fiscal_batches b on b.id=o.batch_id
    join public.company_fiscal_profiles p on p.id=o.profile_id left join public.report_reviews r on r.id=b.review_id where o.id=p_operation),false);
$$;

-- Old actions cannot create a new review/batch for an archived import either.
create function private.active_report_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare report_id uuid; company_id uuid;
begin
 if tg_table_name='report_reviews' then report_id:=new.import_id;company_id:=new.company_id;
 else
  if new.origin<>'report' then return new;end if;
  select import_id into report_id from public.report_reviews where id=new.review_id;company_id:=new.company_id;
 end if;
 perform 1 from public.companies where id=company_id for update;
 if exists(select 1 from public.report_imports where id=report_id and archived_at is not null) then raise exception 'Import archived' using errcode='55000';end if;
 return new;
end $$;
revoke all on function private.active_report_guard() from public,anon,authenticated,service_role;
create trigger report_review_active_import before insert on public.report_reviews for each row execute function private.active_report_guard();
create trigger fiscal_batch_active_import before insert on public.fiscal_batches for each row execute function private.active_report_guard();
create function public.report_request_snapshot(p_import uuid,p_request uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('id',b.id,'snapshot',r.snapshot)
 from public.fiscal_batches b join public.report_reviews r on r.id=b.review_id and r.tenant_id=b.tenant_id
 join public.tenants t on t.id=b.tenant_id
 where r.import_id=p_import and b.request_id=p_request and t.owner_user_id=auth.uid() and b.created_by=auth.uid() limit 1;
$$;
revoke all on function public.report_request_snapshot(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.report_request_snapshot(uuid,uuid) to authenticated;
commit;
