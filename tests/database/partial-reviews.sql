-- Disposable PostgreSQL only. No HTTP, A1, real email or fiscal transmission.
begin;
create temporary table partial_checks(name text primary key);
create function pg_temp.partial_check(condition boolean,name text) returns void language plpgsql as $$
begin if condition is distinct from true then raise exception 'Partial review assertion failed: %',name;end if;insert into pg_temp.partial_checks values(name);end $$;
select set_config('test.partial_company',(select c.id::text from public.companies c join public.tenants t on t.id=c.tenant_id where t.owner_user_id='00000000-0000-4000-8000-000000000001' limit 1),true);
select set_config('test.partial_tenant',(select tenant_id::text from public.companies where id=current_setting('test.partial_company')::uuid),true);
delete from private.operation_limits where tenant_id=current_setting('test.partial_tenant')::uuid;
select set_config('test.partial_import',public.register_report('00000000-0000-4000-8000-000000000001',current_setting('test.partial_company')::uuid,'partial-fixture.csv',encode(convert_to('partial28-synthetic','UTF8'),'base64'))->>'id',true);
update public.report_imports set status='parsed',row_count=3,parsed_payload='{"review":{"rows":[{"location":{"row":2},"amount":"1.10","currency":"BRL"},{"location":{"row":3},"amount":"2.20","currency":"BRL"},{"location":{"row":4},"amount":"-3.30","currency":"BRL"}]},"reportedSellers":[{"location":{"row":2},"storeId":"partial28-a","referencePeriod":"2026-11"},{"location":{"row":3},"storeId":"partial28-b","referencePeriod":"2026-11"},{"location":{"row":4},"storeId":"partial28-c","referencePeriod":"2026-11"}]}' where id=current_setting('test.partial_import')::uuid;
select set_config('test.partial_snapshot',jsonb_build_object('contractVersion',1,'environment','homologation','companyId',c.id,'issuerCnpj',c.cnpj,'importId',r.id,'fileSha256',r.file_sha256,
 'profileId',p.id,'profileSha256',p.configuration_sha256,'profileVersion',p.version,'competenceDate','2026-12-01','commissionType','Synthetic commission','evidenceReference','Synthetic partial review',
 'recipientRoleConfirmed',true,'recipientChoice','single_recipient','grouping','per_row','sourceRows',3,'currency','BRL','selectionVersion',1,'deferredRows','[3,4]'::jsonb,'previouslyPreparedRows','[]'::jsonb,'total','1.10',
 'groups',jsonb_build_array(jsonb_build_object('sourceRows','[2]'::jsonb,'sourceClaims',jsonb_build_array(private.report_source_claim(c.cnpj,r.parsed_payload->'reportedSellers'->0,'BRL')),'allocations','[{"row":2,"amount":"1.10"}]'::jsonb,'amount','1.10','recipient','{"kind":"cnpj","document":"11222333000181","country":"BR","legalName":"Synthetic recipient"}'::jsonb)))::text,true)
 from public.report_imports r join public.companies c on c.id=r.company_id join lateral(select * from public.company_fiscal_profiles where company_id=c.id order by version desc limit 1)p on true where r.id=current_setting('test.partial_import')::uuid;
select pg_temp.partial_check(private.report_source_claim('11222333000181','{"storeId":"partial28-a","referencePeriod":"2026-11"}','BRL')=encode(sha256(convert_to('["11222333000181","shopee","seller-month","partial28-a","2026-11","BRL"]','UTF8')),'hex'),'scope matches canonical JavaScript array');
do $$ declare s jsonb:=current_setting('test.partial_snapshot')::jsonb;begin
 begin perform public.save_report_review('00000000-0000-4000-8000-000000000002',(s->>'importId')::uuid,(s->>'profileId')::uuid,0,s);raise exception 'Cross account partial accepted';exception when insufficient_privilege then perform pg_temp.partial_check(true,'partial ownership');end;
 begin perform public.save_report_review('00000000-0000-4000-8000-000000000001',(s->>'importId')::uuid,(s->>'profileId')::uuid,0,jsonb_set(s,'{deferredRows}','[3]'));raise exception 'Missing source row accepted';exception when invalid_parameter_value then perform pg_temp.partial_check(true,'no source row silently disappears');end;
 begin perform public.save_report_review('00000000-0000-4000-8000-000000000001',(s->>'importId')::uuid,(s->>'profileId')::uuid,0,jsonb_set(s,'{deferredRows}','[2,4]'));raise exception 'Overlap accepted';exception when invalid_parameter_value then perform pg_temp.partial_check(true,'ready and deferred are disjoint');end;
 begin perform public.save_report_review('00000000-0000-4000-8000-000000000001',(s->>'importId')::uuid,(s->>'profileId')::uuid,0,jsonb_set(s,'{groups,0,sourceClaims,0}',to_jsonb(repeat('f',64))));raise exception 'Forged claim accepted';exception when invalid_parameter_value then perform pg_temp.partial_check(true,'partial claim derives from original row');end;
 begin perform public.save_report_review('00000000-0000-4000-8000-000000000001',(s->>'importId')::uuid,(s->>'profileId')::uuid,0,jsonb_set(jsonb_set(s,'{previouslyPreparedRows}','[3]'),'{deferredRows}','[4]'));raise exception 'Forged prepared row accepted';exception when serialization_failure then perform pg_temp.partial_check(true,'prepared partition must match actual reservations');end;
 begin perform public.save_report_review('00000000-0000-4000-8000-000000000001',(s->>'importId')::uuid,(s->>'profileId')::uuid,0,jsonb_set(s,'{total}','"9.99"'));raise exception 'Wrong total accepted';exception when invalid_parameter_value then perform pg_temp.partial_check(true,'selected total stays exact');end;
end $$;
select set_config('test.partial_saved',public.save_report_review('00000000-0000-4000-8000-000000000001',(current_setting('test.partial_snapshot')::jsonb->>'importId')::uuid,(current_setting('test.partial_snapshot')::jsonb->>'profileId')::uuid,0,current_setting('test.partial_snapshot')::jsonb)::text,true);
select public.confirm_report_review('00000000-0000-4000-8000-000000000001',(current_setting('test.partial_saved')::jsonb->>'id')::uuid,current_setting('test.partial_saved')::jsonb->>'sha256');
select set_config('test.partial_batch',public.enqueue_report_fiscal('00000000-0000-4000-8000-000000000001',(current_setting('test.partial_saved')::jsonb->>'id')::uuid,current_setting('test.partial_saved')::jsonb->>'sha256','00000000-0000-4000-8000-000000002801')->>'id',true);
select pg_temp.partial_check((select count(*)=1 and sum(amount)=1.10 and max(transmit_count)=0 from public.fiscal_operations where batch_id=current_setting('test.partial_batch')::uuid),'only selected row queued without transmission');
select pg_temp.partial_check(private.report_prepared_rows(current_setting('test.partial_import')::uuid,'homologation')='[2]'::jsonb,'reserved row recovered from actual source claim');
-- Fix a deferred row while preserving the original negative row and the first queued cohort.
do $$ declare s jsonb:=current_setting('test.partial_snapshot')::jsonb;begin
 s:=s||'{"deferredRows":[4],"previouslyPreparedRows":[2],"total":"2.20"}'::jsonb;
 s:=jsonb_set(s,'{groups,0,sourceRows}','[3]');s:=jsonb_set(s,'{groups,0,allocations}','[{"row":3,"amount":"2.20"}]');s:=jsonb_set(s,'{groups,0,amount}','"2.20"');
 s:=jsonb_set(s,'{groups,0,sourceClaims}',jsonb_build_array(private.report_source_claim(s->>'issuerCnpj','{"storeId":"partial28-b","referencePeriod":"2026-11"}','BRL')));
 perform set_config('test.partial_next',s::text,true);
end $$;
select set_config('test.partial_saved2',public.save_report_review('00000000-0000-4000-8000-000000000001',(current_setting('test.partial_next')::jsonb->>'importId')::uuid,(current_setting('test.partial_next')::jsonb->>'profileId')::uuid,1,current_setting('test.partial_next')::jsonb)::text,true);
select pg_temp.partial_check((select private.fiscal_operation_current(id) from public.fiscal_operations where batch_id=current_setting('test.partial_batch')::uuid),'disjoint partial revision preserves first approved cohort');
select public.confirm_report_review('00000000-0000-4000-8000-000000000001',(current_setting('test.partial_saved2')::jsonb->>'id')::uuid,current_setting('test.partial_saved2')::jsonb->>'sha256');
select set_config('test.partial_batch2',public.enqueue_report_fiscal('00000000-0000-4000-8000-000000000001',(current_setting('test.partial_saved2')::jsonb->>'id')::uuid,current_setting('test.partial_saved2')::jsonb->>'sha256','00000000-0000-4000-8000-000000002802')->>'id',true);
select pg_temp.partial_check((select count(*)=2 and sum(amount)=3.30 and max(transmit_count)=0 from public.fiscal_operations where batch_id in(current_setting('test.partial_batch')::uuid,current_setting('test.partial_batch2')::uuid)),'fixed deferred row creates exactly one further operation');
select pg_temp.partial_check(private.report_prepared_rows(current_setting('test.partial_import')::uuid,'homologation')='[2,3]'::jsonb,'both selected cohorts remain reserved');
select pg_temp.partial_check((select parsed_payload#>>'{review,rows,2,amount}'='-3.30' from public.report_imports where id=current_setting('test.partial_import')::uuid),'deferred negative source remains untouched');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('test.partial_context',public.report_emission_context(current_setting('test.partial_import')::uuid,'homologation')::text,true);
select set_config('test.partial_replay',public.report_request_snapshot(current_setting('test.partial_import')::uuid,'00000000-0000-4000-8000-000000002801')::text,true);
reset role;
select pg_temp.partial_check(current_setting('test.partial_context')::jsonb->'preparedRows'='[2,3]'::jsonb,'owner context contains prepared source rows only');
select pg_temp.partial_check(current_setting('test.partial_replay')::jsonb->>'id'=current_setting('test.partial_batch'),'lost acknowledgement returns original batch after later revision');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$begin
 begin perform public.report_emission_context(current_setting('test.partial_import')::uuid,'homologation');raise exception 'Other owner read context';exception when insufficient_privilege then null;end;
end $$;
reset role;
select pg_temp.partial_check(true,'other owner cannot read selection context');
do $$begin
 begin perform public.archive_report_import('00000000-0000-4000-8000-000000000002',current_setting('test.partial_import')::uuid);raise exception 'Other owner archived';exception when insufficient_privilege then perform pg_temp.partial_check(true,'other actor cannot archive');end;
end $$;
select pg_temp.partial_check(public.archive_report_import('00000000-0000-4000-8000-000000000001',current_setting('test.partial_import')::uuid),'owner archive succeeds');
select pg_temp.partial_check(public.archive_report_import('00000000-0000-4000-8000-000000000001',current_setting('test.partial_import')::uuid),'archive is idempotent');
select pg_temp.partial_check((select count(*)=1 from public.audit_events where resource_id=current_setting('test.partial_import')::uuid and event='report.archived'),'archive audited once');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('test.partial_visible',(select count(*)::text from public.report_imports where id=current_setting('test.partial_import')::uuid),true);
do $$begin
 begin perform public.archive_report_import('00000000-0000-4000-8000-000000000001',current_setting('test.partial_import')::uuid);raise exception 'Client invoked service archive';exception when insufficient_privilege then null;end;
end $$;
reset role;
select pg_temp.partial_check(current_setting('test.partial_visible')='0','archived import hidden by RLS');
select pg_temp.partial_check(true,'client cannot invoke privileged archive');
select pg_temp.partial_check((select private.fiscal_operation_current(id) from public.fiscal_operations where batch_id=current_setting('test.partial_batch')::uuid),'archiving does not cancel approved fiscal work');
do $$declare s jsonb:=current_setting('test.partial_next')::jsonb;begin
 begin perform public.save_report_review('00000000-0000-4000-8000-000000000001',(s->>'importId')::uuid,(s->>'profileId')::uuid,2,s);raise exception 'Archived import prepared';exception when object_not_in_prerequisite_state then perform pg_temp.partial_check(true,'archived import cannot prepare a new review');end;
end $$;
select pg_temp.partial_check(public.register_report('00000000-0000-4000-8000-000000000001',current_setting('test.partial_company')::uuid,'partial-fixture.csv',encode(convert_to('partial28-synthetic','UTF8'),'base64'))->>'id'=current_setting('test.partial_import'),'reupload restores exact same import identity');
select pg_temp.partial_check((select archived_at is null from public.report_imports where id=current_setting('test.partial_import')::uuid),'restored import visible again');
select pg_temp.partial_check(private.report_prepared_rows(current_setting('test.partial_import')::uuid,'homologation')='[2,3]'::jsonb,'reupload cannot reset fiscal source reservations');
select 'PARTIAL_ASSERTIONS='||count(*) from partial_checks;
rollback;
