begin;
-- Explicit individual production consent. No historical operations, counters or report approvals are rewritten.
create table private.production_standalone_approvals (
 batch_id uuid primary key references public.fiscal_batches(id),
 tenant_id uuid not null references public.tenants(id),
 snapshot_sha256 text not null check(snapshot_sha256~'^[a-f0-9]{64}$'),
 confirmed_by uuid not null references auth.users(id),confirmed_at timestamptz not null default now()
);
revoke all on private.production_standalone_approvals from public,anon,authenticated,service_role;
alter table private.production_standalone_approvals enable row level security;
alter table private.production_standalone_approvals force row level security;

create or replace function private.enqueue_fiscal_environment(p_actor uuid,p_company uuid,p_review uuid,p_request uuid,p_snapshot jsonb,p_profile jsonb,p_profile_id uuid,p_profile_sha256 text,p_environment text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare company public.companies; batch public.fiscal_batches; existing public.fiscal_batches;
  group_data jsonb; scope text; operation uuid; issuer_series text; total_groups integer;
  payload_hash text; existing_operation uuid;
begin
  if p_environment is null or p_environment not in ('homologation','production') or (p_review is not null and p_snapshot->>'environment' is distinct from p_environment) then raise exception 'Invalid fiscal environment' using errcode='22023';end if;
  select c.* into company from public.companies c join public.tenants t on t.id=c.tenant_id
    where c.id=p_company and t.owner_user_id=p_actor for update of c;
  if company.id is null then raise exception 'Company unavailable' using errcode='42501'; end if;
  payload_hash := encode(sha256(convert_to(jsonb_build_object('snapshot',p_snapshot,'profile',p_profile,'profileId',p_profile_id,'profileHash',p_profile_sha256)::text,'UTF8')),'hex');
  select * into existing from public.fiscal_batches where company_id=company.id and environment=p_environment and
    ((p_review is not null and review_id=p_review) or request_id=p_request);
  if existing.id is not null then
    if existing.snapshot_sha256<>payload_hash then raise exception 'Request content changed' using errcode='40001'; end if;
    return jsonb_build_object('id',existing.id,'duplicate',true);
  end if;
  if p_request is null or company.cnpj !~ '^[0-9]{14}$' or jsonb_typeof(p_snapshot->'groups') is distinct from 'array' or p_profile->>'issuerMunicipality' is null or
    not (p_profile->>'issuerMunicipality' ~ '^[1-9][0-9]{6}$') or p_profile->>'series' is null or not (p_profile->>'series' ~ '^[0-9]{1,5}$') or
    p_profile->>'simplesOption' is distinct from (case company.tax_regime when 'mei' then '2' else '3' end) then
    raise exception 'Invalid fiscal preparation' using errcode='22023';
  end if;
  total_groups:=jsonb_array_length(p_snapshot->'groups');issuer_series:=lpad(p_profile->>'series',5,'0');
  if total_groups not between 1 and 500 or issuer_series::integer not between 1 and 49999 or
    (p_snapshot->>'competenceDate')::date >= date '2027-01-01' then raise exception 'Fiscal preparation limit' using errcode='22023'; end if;
  -- Before A1 verification, deduplication is tenant-local and does not reveal or reserve another account's legal namespace.
  for group_data in select value from jsonb_array_elements(p_snapshot->'groups') loop
    if jsonb_typeof(group_data->'sourceClaims') is distinct from 'array' or jsonb_array_length(group_data->'sourceClaims')<1 then
      raise exception 'Source scope missing' using errcode='22023'; end if;
    for scope in select jsonb_array_elements_text(group_data->'sourceClaims') loop
      if scope !~ '^[0-9a-f]{64}$' then raise exception 'Invalid source scope' using errcode='22023'; end if;
      select operation_id into existing_operation from private.fiscal_source_reservations where tenant_id=company.tenant_id and environment=p_environment and scope_sha256=scope;
      if existing_operation is not null then
        if p_review is null then
          select b.* into existing from public.fiscal_batches b join public.fiscal_operations o on o.batch_id=b.id
            where o.id=existing_operation and b.company_id=company.id and b.snapshot_sha256=payload_hash and private.fiscal_operation_current(o.id);
          if existing.id is not null then return jsonb_build_object('id',existing.id,'duplicate',true); end if;
        end if;
        raise exception 'Source already reserved' using errcode='23505';
      end if;
    end loop;
  end loop;
  if not private.take_limit(company.tenant_id,'enqueue_fiscal',10) then raise exception 'Fiscal queue limit' using errcode='P0001'; end if;
  insert into public.fiscal_batches(tenant_id,company_id,origin,environment,review_id,request_id,snapshot_sha256,created_by)
    values(company.tenant_id,company.id,case when p_review is null then 'standalone' else 'report' end,p_environment,p_review,p_request,payload_hash,p_actor) returning * into batch;
  for group_data in select value from jsonb_array_elements(p_snapshot->'groups') loop
    insert into public.fiscal_operations(tenant_id,company_id,batch_id,environment,profile_id,profile_sha256,profile_snapshot,issuer_cnpj,recipient,intermediary,
      competence_date,commission_type,amount,foreign_amount,dps_series)
      values(company.tenant_id,company.id,batch.id,p_environment,p_profile_id,p_profile_sha256,p_profile,company.cnpj,group_data->'recipient',group_data->'intermediary',
        (p_snapshot->>'competenceDate')::date,p_snapshot->>'commissionType',(group_data->>'amount')::numeric,(group_data->>'foreignAmount')::numeric,issuer_series) returning id into operation;
    insert into private.fiscal_execution(operation_id) values(operation);
    for scope in select jsonb_array_elements_text(group_data->'sourceClaims') loop
      insert into private.fiscal_source_reservations values(company.tenant_id,p_environment,scope,operation);
    end loop;
    insert into public.audit_events(tenant_id,company_id,actor_id,event,resource_id) values(company.tenant_id,company.id,p_actor,'fiscal.queued',operation);
  end loop;
  return jsonb_build_object('id',batch.id,'duplicate',false);
end $$;
create or replace function private.fiscal_operation_current(p_operation uuid) returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select (o.environment='homologation' or (o.environment='production' and private.production_company_ready(c.id) and ((b.origin='report' and exists(select 1 from private.production_batch_approvals a where a.batch_id=b.id and a.tenant_id=o.tenant_id and a.review_sha256=r.snapshot_sha256 and a.email_confirmed)) or (b.origin='standalone' and b.review_id is null and exists(select 1 from private.production_standalone_approvals a where a.batch_id=b.id and a.tenant_id=o.tenant_id and a.snapshot_sha256=b.snapshot_sha256 and a.confirmed_by=b.created_by))))) and c.cnpj=o.issuer_cnpj and p.configuration_sha256=o.profile_sha256 and
    p.configuration->>'simplesOption'=(case c.tax_regime when 'mei' then '2' else '3' end) and
    p.id=(select id from public.company_fiscal_profiles where company_id=c.id order by version desc limit 1) and
    (b.origin='standalone' or (b.review_id=(select id from public.report_reviews where import_id=r.import_id order by version desc limit 1) and
      exists(select 1 from public.review_confirmations where review_id=r.id and snapshot_sha256=r.snapshot_sha256)))
  from public.fiscal_operations o join public.companies c on c.id=o.company_id join public.fiscal_batches b on b.id=o.batch_id
    join public.company_fiscal_profiles p on p.id=o.profile_id left join public.report_reviews r on r.id=b.review_id where o.id=p_operation),false);
$$;

create function public.issue_standalone_for_environment(p_actor uuid,p_company uuid,p_profile uuid,p_expected_profile_sha256 text,p_request uuid,
 p_data jsonb,p_configuration jsonb,p_remember boolean,p_expected_template_version integer,p_environment text,p_confirmed boolean,p_email_confirmed boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare company public.companies;profile public.company_fiscal_profiles;scope text;snapshot jsonb;result jsonb;
 previous public.standalone_templates;defaults jsonb;next_version integer;batch public.fiscal_batches;
begin
 if p_environment is null or p_environment not in ('homologation','production') or p_confirmed is distinct from true or p_email_confirmed is null then
  raise exception 'Explicit fiscal consent required' using errcode='22023';end if;
 if p_environment='homologation' then
  result:=public.issue_standalone(p_actor,p_company,p_profile,p_expected_profile_sha256,p_request,p_data,p_configuration,p_remember,p_expected_template_version);
  if p_email_confirmed then perform public.enable_invoice_email(p_actor,(result->>'id')::uuid);end if;
  return result;
 end if;
  select c.* into company from public.companies c join public.tenants t on t.id=c.tenant_id where c.id=p_company and t.owner_user_id=p_actor for update of c;
  if company.id is null then raise exception 'Company unavailable' using errcode='42501'; end if;
  select * into profile from public.company_fiscal_profiles where company_id=company.id order by version desc limit 1;
  if profile.id is null or profile.id is distinct from p_profile or profile.configuration_sha256 is distinct from p_expected_profile_sha256 then
    raise exception 'Profile changed' using errcode='40001'; end if;
  if p_data is null or jsonb_typeof(p_data->'recipient') is distinct from 'object' or p_data->>'amount' is null or
    not (p_data->>'amount' ~ '^(0|[1-9][0-9]{0,14})\.[0-9]{2}$') or p_data->>'competenceDate' is null or
    not (p_data->>'competenceDate' ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$') or p_data->>'commissionType' is null or
    length(p_data->>'commissionType') not between 1 and 120 or octet_length(p_data::text)>30000 then
    raise exception 'Invalid standalone data' using errcode='22023'; end if;
  if (p_data->>'amount')::numeric<=0 or (p_data->>'competenceDate')::date<profile.valid_from then raise exception 'Invalid standalone competence or amount' using errcode='22023'; end if;
  if p_data ? 'foreignAmount' and (jsonb_typeof(p_data->'foreignAmount') is distinct from 'string' or
    not (p_data->>'foreignAmount' ~ '^(0|[1-9][0-9]{0,14})\.[0-9]{2}$')) then raise exception 'Invalid foreign amount' using errcode='22023'; end if;
  if length(coalesce(p_data->>'reference',''))>200 then raise exception 'Payment reference limit' using errcode='22023'; end if;
  -- Payment identity does not change when someone edits an address, description or tax parameter.
  scope:=encode(sha256(convert_to(jsonb_build_object('issuer',company.cnpj,'kind','standalone','recipient',
    jsonb_build_array(p_data#>>'{recipient,kind}',p_data#>>'{recipient,document}',p_data#>>'{recipient,country}'),
    'payment',case when btrim(coalesce(p_data->>'reference',''))<>'' then jsonb_build_array('reference',btrim(p_data->>'reference')) else
      jsonb_build_array('unreferenced',p_data->>'competenceDate',p_data->>'amount','BRL') end)::text,'UTF8')),'hex');
  snapshot:=jsonb_build_object('environment','production','competenceDate',p_data->>'competenceDate','commissionType',p_data->>'commissionType','reference',coalesce(p_data->>'reference',''),'groups',
    jsonb_build_array(jsonb_build_object('amount',p_data->>'amount','recipient',p_data->'recipient','intermediary',p_data->'intermediary',
      'foreignAmount',p_data->>'foreignAmount','sourceClaims',jsonb_build_array(scope))));

 if not private.production_company_ready(company.id) then raise exception 'Production prerequisites missing' using errcode='55000';end if;
 if p_email_confirmed and (p_data#>>'{recipient,email}' is null or p_data#>>'{recipient,email}' !~ '^[^[:space:]<>@,;]+@[^[:space:]<>@,;]+[.][^[:space:]<>@,;]+$') then
  raise exception 'Delivery destination required' using errcode='22023';end if;
 select * into previous from public.standalone_templates where company_id=company.id and provider='shopee' order by version desc limit 1;
 result:=private.enqueue_fiscal_environment(p_actor,company.id,null,p_request,snapshot,p_configuration,profile.id,profile.configuration_sha256,'production');
 select * into batch from public.fiscal_batches where id=(result->>'id')::uuid and company_id=company.id and tenant_id=company.tenant_id and environment='production' and origin='standalone' and review_id is null;
 if batch.id is null then raise exception 'Individual batch unavailable' using errcode='42501';end if;
 insert into private.production_standalone_approvals(batch_id,tenant_id,snapshot_sha256,confirmed_by)
 values(batch.id,company.tenant_id,batch.snapshot_sha256,p_actor) on conflict(batch_id) do nothing;
 if not exists(select 1 from private.production_standalone_approvals where batch_id=batch.id and tenant_id=company.tenant_id and snapshot_sha256=batch.snapshot_sha256 and confirmed_by=p_actor) then
  raise exception 'Individual consent changed' using errcode='40001';end if;
 next_version:=coalesce(previous.version,0);
 if p_remember is true and (result->>'duplicate')::boolean is not true then
  if p_expected_template_version is distinct from next_version then raise exception 'Template changed' using errcode='40001';end if;
  defaults:=jsonb_build_object('recipient',p_data->'recipient','intermediary',p_data->'intermediary','commissionType',p_data->>'commissionType','configuration',p_configuration);
  if previous.id is null or previous.defaults is distinct from defaults or previous.profile_id is distinct from p_profile then
   next_version:=next_version+1;
   insert into public.standalone_templates(tenant_id,company_id,profile_id,version,provider,defaults,created_by)
   values(company.tenant_id,company.id,p_profile,next_version,'shopee',defaults,p_actor);
  end if;
 end if;
 if p_email_confirmed then perform public.enable_invoice_email(p_actor,batch.id);end if;
 insert into public.audit_events(tenant_id,company_id,actor_id,event,resource_id)
 values(company.tenant_id,company.id,p_actor,'fiscal.production_standalone_confirmed',batch.id);
 return result||jsonb_build_object('templateVersion',next_version);
end $$;

-- This action is explicit delivery consent. Bind individual delivery to the same immutable batch hash.
create or replace function public.enable_invoice_email(p_actor uuid,p_batch uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare b public.fiscal_batches;
begin
 select f.* into b from public.fiscal_batches f join public.tenants t on t.id=f.tenant_id where f.id=p_batch and t.owner_user_id=p_actor for update of f;
 if b.id is null then raise exception 'Batch unavailable' using errcode='42501';end if;
 if b.environment='production' and b.origin='standalone' then
  if not exists(select 1 from private.production_standalone_approvals a where a.batch_id=b.id and a.tenant_id=b.tenant_id and a.snapshot_sha256=b.snapshot_sha256 and a.confirmed_by=p_actor) then
   raise exception 'Individual consent unavailable' using errcode='55000';end if;
  insert into private.production_batch_approvals(batch_id,tenant_id,review_sha256,confirmed_by,email_confirmed)
  values(b.id,b.tenant_id,b.snapshot_sha256,p_actor,true) on conflict(batch_id) do nothing;
  if not exists(select 1 from private.production_batch_approvals where batch_id=b.id and tenant_id=b.tenant_id and review_sha256=b.snapshot_sha256 and confirmed_by=p_actor and email_confirmed) then
   raise exception 'Delivery consent changed' using errcode='40001';end if;
 end if;
 insert into public.invoice_email_batches values(b.id,b.tenant_id,b.company_id,p_actor,now()) on conflict(batch_id) do nothing;
 perform private.seed_invoice_emails(b.tenant_id);
 insert into public.audit_events(tenant_id,company_id,actor_id,event,resource_id) values(b.tenant_id,b.company_id,p_actor,'email.enabled',b.id);
 return true;
end $$;
create function public.fiscal_standalone_environment_ready() returns boolean language sql stable security definer set search_path='' as $$ select true; $$;
revoke all on function private.enqueue_fiscal_environment(uuid,uuid,uuid,uuid,jsonb,jsonb,uuid,text,text),private.fiscal_operation_current(uuid) from public,anon,authenticated,service_role;
revoke all on function public.issue_standalone_for_environment(uuid,uuid,uuid,text,uuid,jsonb,jsonb,boolean,integer,text,boolean,boolean),public.fiscal_standalone_environment_ready() from public,anon,authenticated;
grant execute on function public.issue_standalone_for_environment(uuid,uuid,uuid,text,uuid,jsonb,jsonb,boolean,integer,text,boolean,boolean),public.fiscal_standalone_environment_ready() to service_role;
commit;
