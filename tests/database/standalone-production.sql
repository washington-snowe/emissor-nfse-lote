-- Disposable PostgreSQL only. No real fiscal document, HTTP or email is produced.
create temporary table standalone_assertions(name text primary key);
grant insert on standalone_assertions to authenticated,service_role;
create function pg_temp.single_check(ok boolean,name text) returns void language plpgsql as $$ begin
 if ok is distinct from true then raise exception 'Individual production assertion failed: %',name;end if;
 insert into standalone_assertions values(name);end $$;
select set_config('test.single.configuration',configuration::text,false) from public.company_fiscal_profiles where id=current_setting('test.prod.profile')::uuid;
select set_config('test.single.template',coalesce(max(version),0)::text,false) from public.standalone_templates where company_id=current_setting('test.prod.company')::uuid;
select set_config('test.single.request',gen_random_uuid()::text,false);
select set_config('test.single.data',jsonb_build_object('amount','12.34','competenceDate','2026-11-29','commissionType','Synthetic individual commission',
 'reference','standalone-production-27','recipient',jsonb_build_object('kind','cnpj','document','11222333000181','country','BR','legalName','Synthetic recipient','email','fixture@example.com'))::text,false);
select set_config('test.single.counters',coalesce((select jsonb_agg(to_jsonb(c) order by environment,issuer_cnpj,municipality,series)::text from private.dps_counters c),'[]'),false);
create function pg_temp.single_issue(p_actor uuid,p_request uuid,p_data jsonb default null,p_confirmed boolean default true,p_email boolean default false,p_remember boolean default false,p_hash text default null,p_template integer default null)
returns jsonb language sql as $$ select public.issue_standalone_for_environment(p_actor,current_setting('test.prod.company')::uuid,current_setting('test.prod.profile')::uuid,
 coalesce(p_hash,current_setting('test.prod.profile_hash')),p_request,coalesce(p_data,current_setting('test.single.data')::jsonb),current_setting('test.single.configuration')::jsonb,p_remember,
 coalesce(p_template,current_setting('test.single.template')::integer),'production',p_confirmed,p_email); $$;

select pg_temp.single_check(not has_function_privilege('authenticated','public.issue_standalone_for_environment(uuid,uuid,uuid,text,uuid,jsonb,jsonb,boolean,integer,text,boolean,boolean)','execute'),'individual production queue is server only');
select pg_temp.single_check(not has_table_privilege('authenticated','private.production_standalone_approvals','select'),'individual approvals are private');
select pg_temp.single_check(not has_table_privilege('service_role','private.production_standalone_approvals','insert'),'server cannot forge direct approval rows');
select pg_temp.single_check(not has_function_privilege('service_role','private.enqueue_fiscal_environment(uuid,uuid,uuid,uuid,jsonb,jsonb,uuid,text,text)','execute'),'raw environment enqueue cannot bypass consent');
set role service_role;
do $$ begin
 begin perform pg_temp.single_issue(current_setting('test.prod.actor')::uuid,gen_random_uuid(),null,false);raise exception 'Missing consent accepted';exception when invalid_parameter_value then perform pg_temp.single_check(true,'explicit fiscal consent required');end;
 begin perform pg_temp.single_issue('00000000-0000-4000-8000-000000000002',gen_random_uuid());raise exception 'Foreign actor accepted';exception when insufficient_privilege then perform pg_temp.single_check(true,'another tenant cannot issue for company');end;
 begin perform pg_temp.single_issue(current_setting('test.prod.actor')::uuid,gen_random_uuid(),null,true,false,false,repeat('f',64));raise exception 'Stale profile accepted';exception when serialization_failure then perform pg_temp.single_check(true,'profile hash must still match');end;
 begin perform pg_temp.single_issue(current_setting('test.prod.actor')::uuid,gen_random_uuid(),current_setting('test.single.data')::jsonb||'{"amount":"1.001"}');raise exception 'Rounding accepted';exception when invalid_parameter_value then perform pg_temp.single_check(true,'fractional cents are never rounded');end;
 begin perform pg_temp.single_issue(current_setting('test.prod.actor')::uuid,gen_random_uuid(),current_setting('test.single.data')::jsonb||'{"competenceDate":"2027-01-01"}');raise exception 'Unsupported fiscal year';exception when invalid_parameter_value then perform pg_temp.single_check(true,'unsupported fiscal period remains blocked');end;
 begin perform pg_temp.single_issue(current_setting('test.prod.actor')::uuid,gen_random_uuid(),jsonb_set(current_setting('test.single.data')::jsonb,'{recipient,email}','""'),true,true);raise exception 'Missing email accepted';exception when invalid_parameter_value then perform pg_temp.single_check(true,'optional delivery requires a destination');end;
end $$;
reset role;
create temporary table single_readiness as select * from private.fiscal_production_readiness where company_id=current_setting('test.prod.company')::uuid;
delete from private.fiscal_production_readiness where company_id=current_setting('test.prod.company')::uuid;
set role service_role;
do $$ begin
 begin perform pg_temp.single_issue(current_setting('test.prod.actor')::uuid,gen_random_uuid());raise exception 'Missing production proof';exception when object_not_in_prerequisite_state then perform pg_temp.single_check(true,'production proof remains mandatory');end;
end $$;
reset role;
insert into private.fiscal_production_readiness select * from single_readiness;
set role service_role;
select set_config('test.single.batch',pg_temp.single_issue(current_setting('test.prod.actor')::uuid,current_setting('test.single.request')::uuid,null,true,false,true)->>'id',false);
select pg_temp.single_check(pg_temp.single_issue(current_setting('test.prod.actor')::uuid,current_setting('test.single.request')::uuid)->>'id'=current_setting('test.single.batch'),'retry with same nonce returns original batch');
select pg_temp.single_check(pg_temp.single_issue(current_setting('test.prod.actor')::uuid,gen_random_uuid())->>'id'=current_setting('test.single.batch'),'same payment with new nonce returns original batch');
do $$ begin
 begin perform pg_temp.single_issue(current_setting('test.prod.actor')::uuid,current_setting('test.single.request')::uuid,current_setting('test.single.data')::jsonb||'{"amount":"99.99"}');raise exception 'Changed retry accepted';exception when serialization_failure then perform pg_temp.single_check(true,'changed retry content rejected');end;
 begin perform pg_temp.single_issue(current_setting('test.prod.actor')::uuid,gen_random_uuid(),current_setting('test.single.data')::jsonb||'{"amount":"99.99"}');raise exception 'Same referenced payment changed';exception when unique_violation then perform pg_temp.single_check(true,'payment identity survives value edits');end;
end $$;
reset role;
select pg_temp.single_check((select environment='production' and origin='standalone' and review_id is null from public.fiscal_batches where id=current_setting('test.single.batch')::uuid),'individual batch never fabricates a report');
select pg_temp.single_check((select count(*)=1 from public.fiscal_operations where batch_id=current_setting('test.single.batch')::uuid),'one operation per individual batch');
select pg_temp.single_check((select bool_and(transmit_count=0 and dps_id is null) from public.fiscal_operations where batch_id=current_setting('test.single.batch')::uuid),'preparation does not transmit or reserve legal identity');
select pg_temp.single_check(not exists(select 1 from public.invoice_email_batches where batch_id=current_setting('test.single.batch')::uuid),'delivery is not enabled without consent');
select pg_temp.single_check((select bool_and(private.fiscal_operation_current(id)) from public.fiscal_operations where batch_id=current_setting('test.single.batch')::uuid),'exact individual consent makes the operation current');
update private.production_standalone_approvals set snapshot_sha256=repeat('f',64) where batch_id=current_setting('test.single.batch')::uuid;
select pg_temp.single_check((select not private.fiscal_operation_current(id) from public.fiscal_operations where batch_id=current_setting('test.single.batch')::uuid),'different snapshot cannot reuse consent');
update private.production_standalone_approvals a set snapshot_sha256=b.snapshot_sha256 from public.fiscal_batches b where a.batch_id=b.id and b.id=current_setting('test.single.batch')::uuid;
select pg_temp.single_check((select not (defaults ? 'amount') and not (defaults ? 'competenceDate') and not (defaults ? 'reference') from public.standalone_templates where company_id=current_setting('test.prod.company')::uuid order by version desc limit 1),'remembered template does not repeat payment fields');
set role service_role;
select pg_temp.single_check(public.enable_invoice_email(current_setting('test.prod.actor')::uuid,current_setting('test.single.batch')::uuid),'owner can explicitly enable delivery later');
reset role;
select pg_temp.single_check(exists(select 1 from private.production_batch_approvals a join public.fiscal_batches b on b.id=a.batch_id where b.id=current_setting('test.single.batch')::uuid and a.review_sha256=b.snapshot_sha256 and a.email_confirmed),'delivery consent is bound to the individual batch hash');
select pg_temp.single_check(current_setting('test.single.counters')=coalesce((select jsonb_agg(to_jsonb(c) order by environment,issuer_cnpj,municipality,series)::text from private.dps_counters c),'[]'),'approval does not reset or advance counters');
select 'STANDALONE_PRODUCTION_ASSERTIONS='||count(*) from standalone_assertions;
