-- Disposable, after historical migration/concurrency/recovery fixtures. No HTTP.
begin;
create function pg_temp.check_paid(ok boolean, msg text) returns void language plpgsql as $$
begin if ok is distinct from true then raise exception 'Paid access assertion: %',msg;end if;end$$;
select set_config('test.paid.customer','00000000-0000-4000-8000-000000000001',true);
select set_config('test.paid.owner','00000000-0000-4000-8000-000000000002',true);
select set_config('test.paid.tenant',(select id::text from public.tenants where owner_user_id=current_setting('test.paid.customer')::uuid),true);
update auth.users set email='customer@example.test',email_confirmed_at=now(),banned_until=null where id=current_setting('test.paid.customer')::uuid;
update auth.users set email='whashingtonexpedito@gmail.com',email_confirmed_at=now(),banned_until=null where id=current_setting('test.paid.owner')::uuid;
insert into private.rex_admin(user_id,email) values(current_setting('test.paid.owner')::uuid,'whashingtonexpedito@gmail.com');
select pg_temp.check_paid(private.is_rex_admin(current_setting('test.paid.owner')::uuid),'verified owner admin');
select pg_temp.check_paid(not private.is_rex_admin(current_setting('test.paid.customer')::uuid),'customer never admin');
select pg_temp.check_paid(private.can_issue_notes((select id from public.tenants where owner_user_id=current_setting('test.paid.owner')::uuid)),'owner unlimited without plan');
update public.account_subscriptions set status='canceled' where tenant_id=current_setting('test.paid.tenant')::uuid;
insert into private.note_credit_grants(id,actor_id,tenant_id,quantity,remaining,reason) values(gen_random_uuid(),current_setting('test.paid.owner')::uuid,current_setting('test.paid.tenant')::uuid,10000,10000,'Synthetic credit must not replace a paid plan');
select pg_temp.check_paid(not private.can_issue_notes(current_setting('test.paid.tenant')::uuid),'no paid plan denied regardless of existing free credits');
do $$declare c public.companies;begin
 select * into c from public.companies where tenant_id=current_setting('test.paid.tenant')::uuid limit 1;
 c.id:=gen_random_uuid();
 begin insert into public.companies select (c).*;raise exception 'Unpaid business setup accepted';
 exception when sqlstate '55000' then if sqlerrm<>'BILLING_PLAN_REQUIRED' then raise;end if;end;
end$$;
select pg_temp.check_paid(not has_function_privilege('authenticated','private.can_issue_notes(uuid)','execute'),'private helper not callable');
select pg_temp.check_paid(not has_table_privilege('authenticated','private.rex_admin','insert'),'cannot promote identity');
set role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('test.paid.customer'))::text,true);
select pg_temp.check_paid(public.rex_issuance_access()->>'allowed'='false','RPC scoped to own customer');
select set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('test.paid.owner'))::text,true);
select pg_temp.check_paid(public.rex_issuance_access()->>'unlimited'='true','RPC owner exemption');
reset role;
set role service_role;
do $$begin
 perform public.rex_admin_dashboard(current_setting('test.paid.customer')::uuid,'');
 raise exception 'Customer reached admin RPC';
 exception when insufficient_privilege then null;
end$$;
reset role;
do $$begin
 update private.rex_admin set email='different@example.test';
 raise exception 'Other admin address accepted';
 exception when check_violation then null;
end$$;
-- Clone only the structural fields of a synthetic historical batch to exercise
-- the actual BEFORE INSERT guard; no operations or fiscal requests are created.
create function pg_temp.try_batch() returns uuid language plpgsql as $$
declare b public.fiscal_batches;new_id uuid:=gen_random_uuid();begin
 select * into b from public.fiscal_batches where tenant_id=current_setting('test.paid.tenant')::uuid limit 1;
 if b.id is null then raise exception 'Missing paid test fixture';end if;
 b.id:=new_id;b.request_id:=gen_random_uuid();b.review_id:=null;b.origin:='standalone';
 insert into public.fiscal_batches select (b).*;
 return new_id;
end$$;
do $$begin
 perform pg_temp.try_batch();raise exception 'Unpaid queued a batch';
 exception when sqlstate '55000' then if sqlerrm<>'BILLING_PLAN_REQUIRED' then raise;end if;
end$$;
insert into public.account_subscriptions(id,tenant_id,livemode,plan_code,cadence,status,period_start,period_end,cancel_at_period_end,created_at)
 values('sub_paid_gate',current_setting('test.paid.tenant')::uuid,true,'start','monthly','trialing',now()-interval '1 day',now()+interval '29 days',false,now());
select pg_temp.check_paid(not private.can_issue_notes(current_setting('test.paid.tenant')::uuid),'trial cannot issue');
update public.account_subscriptions set status='active' where id='sub_paid_gate';
select pg_temp.check_paid(not private.can_issue_notes(current_setting('test.paid.tenant')::uuid),'active without payment cannot issue');
insert into public.billing_payments(id,tenant_id,subscription_id,livemode,status,paid_cents,refunded_cents,cash_cents,paid_at,created_at)
 values('in_paid_gate',current_setting('test.paid.tenant')::uuid,'sub_paid_gate',false,'paid',1490,0,1490,now(),now());
select pg_temp.check_paid(not private.can_issue_notes(current_setting('test.paid.tenant')::uuid),'test invoice cannot unlock live');
update public.billing_payments set livemode=true where id='in_paid_gate';
select pg_temp.check_paid(private.can_issue_notes(current_setting('test.paid.tenant')::uuid),'paid active live accepted');
select pg_temp.check_paid(pg_temp.try_batch() is not null,'actual batch insert allowed after payment');
do $$declare state text;begin
 foreach state in array array['trialing','past_due','canceled','unpaid','paused','incomplete'] loop
 update public.account_subscriptions set status=state where id='sub_paid_gate';
 perform pg_temp.check_paid(not private.can_issue_notes(current_setting('test.paid.tenant')::uuid),'status denied: '||state);
 end loop;
 update public.account_subscriptions set status='active',cancel_at_period_end=true where id='sub_paid_gate';
 perform pg_temp.check_paid(private.can_issue_notes(current_setting('test.paid.tenant')::uuid),'scheduled cancellation retains already paid current period');
end$$;

update public.billing_payments set refunded_cents=paid_cents where id='in_paid_gate';
select pg_temp.check_paid(not private.can_issue_notes(current_setting('test.paid.tenant')::uuid),'full refund removes paid entitlement');
update public.billing_payments set refunded_cents=0 where id='in_paid_gate';
update public.account_subscriptions set period_end=now()-interval '1 second' where id='sub_paid_gate';
select pg_temp.check_paid(not private.can_issue_notes(current_setting('test.paid.tenant')::uuid),'expired period denied');
-- Old reservations cannot bypass the new send fence after subscription expiry.
do $$declare op uuid;begin
 select id into op from public.fiscal_operations where tenant_id=current_setting('test.paid.tenant')::uuid and transmit_count=0 limit 1;
 if op is null then raise exception 'No unsent fixture';end if;
 begin update public.fiscal_operations set transmit_count=1 where id=op;
 raise exception 'Unpaid transmission increment allowed';
 exception when sqlstate '55000' then if sqlerrm<>'BILLING_PLAN_REQUIRED' then raise;end if;end;
end$$;
update auth.users set email='changed@example.test' where id=current_setting('test.paid.owner')::uuid;
select pg_temp.check_paid(not private.is_rex_admin(current_setting('test.paid.owner')::uuid),'email change removes admin');
update auth.users set email='whashingtonexpedito@gmail.com',email_confirmed_at=null where id=current_setting('test.paid.owner')::uuid;
select pg_temp.check_paid(not private.is_rex_admin(current_setting('test.paid.owner')::uuid),'unconfirmed owner denied');
-- Exact owner exception is checked before usage/credit/overage accounting.
update auth.users set email='whashingtonexpedito@gmail.com',email_confirmed_at=now() where id=current_setting('test.paid.owner')::uuid;
create temp table owner_usage_probe(operation_id uuid,environment text,created_at timestamptz);
create trigger owner_usage_probe after insert on owner_usage_probe for each row execute function private.record_billable_authorization();
-- Rebind the trusted owner fixture to the first tenant; no application role can
-- change this private mapping or Auth email. Rollback restores every fixture.
update auth.users set email='renamed-owner@example.test' where id=current_setting('test.paid.owner')::uuid;
update auth.users set email='whashingtonexpedito@gmail.com',email_confirmed_at=now() where id=current_setting('test.paid.customer')::uuid;
update private.rex_admin set user_id=current_setting('test.paid.customer')::uuid;
select set_config('test.paid.probe',(select id::text from public.fiscal_operations where tenant_id=current_setting('test.paid.tenant')::uuid and environment='production' and not exists(select 1 from private.billing_usage where operation_id=public.fiscal_operations.id) limit 1),true);
insert into owner_usage_probe values(current_setting('test.paid.probe')::uuid,'production',now());
select pg_temp.check_paid((select status='owner_exempt' and subscription_id is null from private.billing_usage where operation_id=current_setting('test.paid.probe')::uuid),'owner authorization never consumes paid quota or overage');
select pg_temp.check_paid((select remaining=10000 from private.note_credit_grants where tenant_id=current_setting('test.paid.tenant')::uuid and reason='Synthetic credit must not replace a paid plan'),'owner consumes no finite credits');
select 'PAID_ACCESS_OK';
rollback;
