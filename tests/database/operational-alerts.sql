begin;
create function pg_temp.monitor_check(ok boolean,msg text) returns void language plpgsql as $$begin if ok is distinct from true then raise exception 'Monitor assertion: %',msg;end if;end$$;
update public.fiscal_operations set created_at=now(),updated_at=now();
update public.invoice_email_deliveries set status='accepted',updated_at=now();
update private.stripe_events set completed_at=now();
update public.account_subscriptions set status='canceled';
select public.scan_operational_alerts();
select pg_temp.monitor_check((select count(*)=0 from private.operational_alerts where state='open'),'healthy baseline');
select set_config('test.monitor.batch',(select batch_id::text from public.fiscal_operations where environment='production' and status='queued' limit 1),true);
update public.fiscal_operations set created_at=now()-interval '20 minutes',updated_at=now()-interval '20 minutes',next_run_at=now()-interval '20 minutes' where batch_id=current_setting('test.monitor.batch')::uuid;
select public.scan_operational_alerts();
select pg_temp.monitor_check((select total>=1 from private.operational_alerts where kind='fiscal_stalled' and state='open'),'stalled batch detected');
-- Changing a lease timestamp alone is not progress.
update public.fiscal_operations set updated_at=now() where batch_id=current_setting('test.monitor.batch')::uuid and status='queued';
select public.scan_operational_alerts();
select pg_temp.monitor_check((select state='open' from private.operational_alerts where kind='fiscal_stalled'),'repeated attempts cannot hide a stalled queue');
select set_config('test.monitor.job',public.claim_operational_alert()::text,true);
select pg_temp.monitor_check(public.claim_operational_alert() is null,'active notification cannot be claimed twice');
select pg_temp.monitor_check(not public.finish_operational_alert('fiscal_stalled',gen_random_uuid(),'accepted'),'stale token refused');
select pg_temp.monitor_check(public.finish_operational_alert(current_setting('test.monitor.job')::jsonb->>'kind',(current_setting('test.monitor.job')::jsonb->>'token')::uuid,'accepted'),'notification acknowledged');
select public.scan_operational_alerts();
select pg_temp.monitor_check(public.claim_operational_alert() is null,'persistent incident does not spam');
update private.operational_alerts set notified_at=now()-interval '7 hours' where kind='fiscal_stalled';
select set_config('test.monitor.job',public.claim_operational_alert()::text,true);
select pg_temp.monitor_check(nullif(current_setting('test.monitor.job'),'') is not null,'persistent incidents receive a bounded reminder');
select public.finish_operational_alert(current_setting('test.monitor.job')::jsonb->>'kind',(current_setting('test.monitor.job')::jsonb->>'token')::uuid,'accepted');

update public.fiscal_operations set next_run_at=now()+interval '1 day' where batch_id=current_setting('test.monitor.batch')::uuid;
select public.scan_operational_alerts();
select pg_temp.monitor_check((select state='resolved' from private.operational_alerts where kind='fiscal_stalled'),'scheduled backoff not a stuck due queue');
update public.fiscal_operations set next_run_at=now()-interval '1 day' where batch_id=current_setting('test.monitor.batch')::uuid;
select public.scan_operational_alerts();
select pg_temp.monitor_check(public.claim_operational_alert() is null,'reopening observes six hour cooldown');
update private.operational_alerts set attempted_at=now()-interval '7 hours' where kind='fiscal_stalled';
select set_config('test.monitor.job',public.claim_operational_alert()::text,true);
update private.operational_alerts set lease_until=now()-interval '1 second' where notification='sending';
select public.scan_operational_alerts();
select pg_temp.monitor_check((select notification='uncertain' from private.operational_alerts where kind='fiscal_stalled'),'interrupted sends are uncertain');
select pg_temp.monitor_check(public.claim_operational_alert() is null,'uncertain notification never retries');
select pg_temp.monitor_check(not has_function_privilege('authenticated','public.scan_operational_alerts()','execute'),'browser cannot scan');
select pg_temp.monitor_check(not has_table_privilege('service_role','private.operational_alerts','select'),'service uses fenced RPCs');
do $$begin perform public.rex_operational_alerts('00000000-0000-4000-8000-000000000002');raise exception 'Other account read incidents';exception when insufficient_privilege then null;end$$;
-- Delivery fixture is structural only; no fiscal XML or provider is contacted.
do $$declare o public.fiscal_operations;doc uuid:=gen_random_uuid();begin
 select * into o from public.fiscal_operations where environment='production' and transmit_count=1 limit 1;
 o.id:=gen_random_uuid();o.dps_id:='DPS'||repeat('7',42);o.dps_number:='99999999';o.status:='authorized';
 insert into public.fiscal_operations select (o).*;
 insert into public.fiscal_documents(id,tenant_id,company_id,operation_id,environment,access_key,xml_sha256)
 values(doc,o.tenant_id,o.company_id,o.id,'production',repeat('9',50),repeat('a',64));
 insert into public.invoice_email_deliveries(document_id,tenant_id,company_id,operation_id,status,test_mode)
 values(doc,o.tenant_id,o.company_id,o.id,'accepted',false);
end$$;
-- Delivery failures and delayed actual email progress have distinct incidents.
select set_config('test.monitor.email',(select e.id::text from public.invoice_email_deliveries e join public.fiscal_operations o on o.id=e.operation_id where o.environment='production' limit 1),true);
select pg_temp.monitor_check(nullif(current_setting('test.monitor.email'),'') is not null,'email fixture exists');
update public.invoice_email_deliveries set status='failed' where id=current_setting('test.monitor.email')::uuid;
select public.scan_operational_alerts();
select pg_temp.monitor_check((select state='open' from private.operational_alerts where kind='email_failed'),'delivery failure detected');
update public.invoice_email_deliveries e set status='accepted',created_at=now()-interval '20 minutes',updated_at=now()-interval '20 minutes'
 where e.operation_id in(select id from public.fiscal_operations where batch_id=(select o.batch_id from public.fiscal_operations o join public.invoice_email_deliveries d on d.operation_id=o.id where d.id=current_setting('test.monitor.email')::uuid));
update public.invoice_email_deliveries set status='queued',updated_at=now(),next_run_at=now() where id=current_setting('test.monitor.email')::uuid;
select public.scan_operational_alerts();
select pg_temp.monitor_check((select state='open' from private.operational_alerts where kind='email_stalled'),'lease updates do not hide email stall');
select pg_temp.monitor_check((select state='resolved' from private.operational_alerts where kind='email_failed'),'fixed delivery failure resolves');
update public.invoice_email_deliveries set status='accepted',updated_at=now() where id=current_setting('test.monitor.email')::uuid;
select public.scan_operational_alerts();
select pg_temp.monitor_check((select state='resolved' from private.operational_alerts where kind='email_stalled'),'accepted delivery resolves stall');
-- A read-only Stripe reconciliation can flag access problems but never grant access.
update private.billing_accounts set monitor_checked_at=now(),monitor_checked_session=checkout_session;
select set_config('test.monitor.customer',(select id::text from public.tenants where owner_user_id='00000000-0000-4000-8000-000000000002'),true);
insert into private.billing_accounts(tenant_id,livemode,customer_id,checkout_session,checkout_started_at)
 values(current_setting('test.monitor.customer')::uuid,true,'cus_monitor_synthetic','cs_monitor_synthetic',now()-interval '20 minutes')
 on conflict(tenant_id,livemode) do update set customer_id=excluded.customer_id,checkout_session=excluded.checkout_session,checkout_started_at=excluded.checkout_started_at,monitor_checked_at=null;
select pg_temp.monitor_check(public.operational_payment_check()->>'session'='cs_monitor_synthetic','stale checkout offered for Stripe verification');
select pg_temp.monitor_check(public.operational_payment_check() is null,'payment checks bounded and deduplicated');
select public.finish_operational_payment_check(current_setting('test.monitor.customer')::uuid,'cs_other',true);
select pg_temp.monitor_check(not (select monitor_payment_issue from private.billing_accounts where tenant_id=current_setting('test.monitor.customer')::uuid and livemode),'wrong checkout cannot create payment evidence');
select public.finish_operational_payment_check(current_setting('test.monitor.customer')::uuid,'cs_monitor_synthetic',true);
select public.scan_operational_alerts();
select pg_temp.monitor_check((select state='open' from private.operational_alerts where kind='payment_pending'),'paid checkout without access detected');
select pg_temp.monitor_check(not private.can_issue_notes(current_setting('test.monitor.customer')::uuid),'monitor does not grant paid entitlement');
update private.billing_accounts set checkout_session='cs_monitor_replacement' where tenant_id=current_setting('test.monitor.customer')::uuid and livemode;
select public.scan_operational_alerts();
select pg_temp.monitor_check((select state='resolved' from private.operational_alerts where kind='payment_pending'),'old checkout evidence cannot implicate a replacement session');
select pg_temp.monitor_check(public.operational_payment_check()->>'session'='cs_monitor_replacement','new checkout is checked without waiting six hours');
-- Aggregate counts must remain complete beyond the 500-row details page.
do $$declare template public.fiscal_operations;b public.fiscal_batches;i int;
begin
 select * into template from public.fiscal_operations where batch_id=current_setting('test.monitor.batch')::uuid and status='queued' limit 1;
 select * into b from public.fiscal_batches where id=template.batch_id;
 b.id:=gen_random_uuid();b.origin:='standalone';b.review_id:=null;b.request_id:=gen_random_uuid();
 insert into public.fiscal_batches select (b).*;
 perform set_config('test.monitor.large',b.id::text,true);
 for i in 1..501 loop
 template.id:=gen_random_uuid();template.batch_id:=b.id;template.dps_id:=null;template.dps_number:=null;template.transmit_count:=0;template.status:='queued';
 insert into public.fiscal_operations select (template).*;
 end loop;
end$$;
set role authenticated;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000001"}',true);
select pg_temp.monitor_check((public.fiscal_batch_summary(current_setting('test.monitor.large')::uuid)->>'total')::int=501,'batch total not truncated');
select pg_temp.monitor_check((public.fiscal_batch_summary(current_setting('test.monitor.large')::uuid)->>'pending')::int=501,'pending includes all rows');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000002"}',true);
do $$begin perform public.fiscal_batch_summary(current_setting('test.monitor.large')::uuid);raise exception 'Foreign summary allowed';exception when insufficient_privilege then null;end$$;
reset role;
select 'MONITOR_OK';
rollback;
