begin;
alter table private.stripe_events add column received_at timestamptz not null default now();
alter table private.billing_accounts add column monitor_checked_at timestamptz;
alter table private.billing_accounts add column monitor_payment_issue boolean not null default false;
alter table private.billing_accounts add column monitor_checked_session text;
alter table private.billing_accounts add column monitor_payment_session text;
create function public.operational_payment_check() returns jsonb language plpgsql security definer set search_path='' as $$
declare a private.billing_accounts;begin
 select * into a from private.billing_accounts where livemode and customer_id is not null and checkout_session is not null
 and checkout_started_at between now()-interval '7 days' and now()-interval '10 minutes'
 and (monitor_checked_session is distinct from checkout_session or coalesce(monitor_checked_at,'-infinity')<now()-interval '6 hours') and not private.can_issue_notes(tenant_id)
 order by monitor_checked_at nulls first for update skip locked limit 1;
 if a.tenant_id is null then return null;end if;
 update private.billing_accounts set monitor_checked_at=now(),monitor_checked_session=checkout_session where tenant_id=a.tenant_id and livemode;
 return jsonb_build_object('tenant',a.tenant_id,'customer',a.customer_id,'session',a.checkout_session);
end$$;
create function public.finish_operational_payment_check(p_tenant uuid,p_session text,p_paid boolean) returns void language sql security definer set search_path='' as $$
 update private.billing_accounts set monitor_payment_issue=p_paid,monitor_payment_session=p_session where tenant_id=p_tenant and livemode and checkout_session=p_session;
$$;
revoke all on function public.operational_payment_check(),public.finish_operational_payment_check(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.operational_payment_check(),public.finish_operational_payment_check(uuid,text,boolean) to service_role;
create table private.operational_alerts(
 kind text primary key check(kind in ('fiscal_stalled','email_failed','email_stalled','payment_pending')),
 total bigint not null,state text not null check(state in ('open','resolved')),
 first_seen_at timestamptz not null default now(),last_seen_at timestamptz not null default now(),
 notification text not null default 'pending' check(notification in ('pending','sending','accepted','uncertain','refused')),
 token uuid,lease_until timestamptz,attempted_at timestamptz,notified_at timestamptz
);
alter table private.operational_alerts enable row level security;
revoke all on private.operational_alerts from public,anon,authenticated,service_role;
create function public.scan_operational_alerts() returns void language plpgsql security definer set search_path='' as $$
declare counts jsonb;k text;n bigint;
begin
 select jsonb_build_object(
 'fiscal_stalled',(select count(*) from (
 select o.batch_id from public.fiscal_operations o where o.environment='production' group by o.batch_id
 having greatest(coalesce(max(o.updated_at) filter(where o.status in ('authorized','rejected','cancelled')),'-infinity'),min(o.created_at) filter(where o.status in ('queued','preparing','sending','reconciling','uncertain')))<now()-interval '15 minutes'
 and bool_or(o.status in ('queued','preparing','sending','reconciling','uncertain') and o.next_run_at<=now())
 ) x),
 'email_failed',(select count(*) from public.invoice_email_deliveries e join public.fiscal_operations o on o.id=e.operation_id where o.environment='production' and e.status in ('failed','blocked','uncertain')),
 'email_stalled',(select count(*) from (
 select o.batch_id from public.invoice_email_deliveries e join public.fiscal_operations o on o.id=e.operation_id
 where o.environment='production' group by o.batch_id having greatest(coalesce(max(e.updated_at) filter(where e.status='accepted'),'-infinity'),min(e.created_at) filter(where e.status in ('queued','processing')))<now()-interval '15 minutes'
 and bool_or(e.status in ('queued','processing') and e.next_run_at<=now())
 union
 select o.batch_id from public.fiscal_operations o join public.invoice_email_batches b on b.batch_id=o.batch_id
 left join public.invoice_email_deliveries e on e.operation_id=o.id
 where o.environment='production' group by o.batch_id having max(o.updated_at)<now()-interval '15 minutes'
 and bool_or(o.status='authorized' and e.id is null)
 ) x),
 'payment_pending', (select count(*) from private.billing_accounts where livemode and monitor_payment_issue and monitor_payment_session=checkout_session and not private.can_issue_notes(tenant_id))
 + (select count(*) from private.stripe_events where livemode and completed_at is null and received_at<now()-interval '10 minutes')
 + (select count(distinct s.tenant_id) from public.account_subscriptions s join public.tenants t on t.id=s.tenant_id join auth.users u on u.id=t.owner_user_id
 where s.livemode and s.status in ('active','incomplete','trialing') and s.period_end>now()
 and u.email_confirmed_at is not null and coalesce(u.banned_until,'-infinity')<=now()
 and not private.can_issue_notes(t.id)
 and exists(select 1 from public.billing_payments p where p.subscription_id=s.id and p.livemode and p.status='paid'
 and p.cash_cents>p.refunded_cents and p.paid_at<now()-interval '10 minutes'))
 ) into counts;
 foreach k in array array['fiscal_stalled','email_failed','email_stalled','payment_pending'] loop
 n:=(counts->>k)::bigint;
 if n>0 then
 insert into private.operational_alerts(kind,total,state) values(k,n,'open')
 on conflict(kind) do update set total=excluded.total,state='open',last_seen_at=now(),
 first_seen_at=case when operational_alerts.state='resolved' then now() else operational_alerts.first_seen_at end,
 notification=case when operational_alerts.state='resolved' and operational_alerts.notification<>'uncertain'
 then 'pending' else operational_alerts.notification end;
 else update private.operational_alerts set total=0,state='resolved',last_seen_at=now() where kind=k;end if;
 end loop;
 update private.operational_alerts set notification='uncertain',token=null,lease_until=null
 where notification='sending' and lease_until<now();
end$$;
create function public.claim_operational_alert() returns jsonb language plpgsql security definer set search_path='' as $$
declare a private.operational_alerts;recipient text;nonce uuid:=gen_random_uuid();
begin
 select u.email into recipient from private.rex_admin r join auth.users u on u.id=r.user_id where private.is_rex_admin(u.id);
 if recipient is null then return null;end if;
 select * into a from private.operational_alerts where state='open' and
 ((notification='pending' and coalesce(attempted_at,'-infinity')<now()-interval '6 hours') or (notification='refused' and attempted_at<now()-interval '30 minutes') or (notification='accepted' and notified_at<now()-interval '6 hours'))
 order by (notification='accepted'),first_seen_at for update skip locked limit 1;
 if a.kind is null then return null;end if;
 update private.operational_alerts set notification='sending',token=nonce,lease_until=now()+interval '2 minutes',attempted_at=now() where kind=a.kind;
 return jsonb_build_object('kind',a.kind,'total',a.total,'token',nonce,'recipient',recipient);
end$$;
create function public.finish_operational_alert(p_kind text,p_token uuid,p_outcome text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_outcome not in ('accepted','uncertain','refused') then return false;end if;
 update private.operational_alerts set notification=p_outcome,token=null,lease_until=null,
 notified_at=case when p_outcome='accepted' then now() else notified_at end
 where kind=p_kind and token=p_token and notification='sending' and lease_until>now();return found;
end$$;
create function public.rex_operational_alerts(p_actor uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.is_rex_admin(p_actor) then raise exception 'Forbidden' using errcode='42501';end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'total',total,'notification',notification,'first_seen_at',first_seen_at) order by first_seen_at),'[]'::jsonb) from private.operational_alerts where state='open');
end$$;
revoke all on function public.scan_operational_alerts(),public.claim_operational_alert(),public.finish_operational_alert(text,uuid,text),public.rex_operational_alerts(uuid) from public,anon,authenticated;
grant execute on function public.scan_operational_alerts(),public.claim_operational_alert(),public.finish_operational_alert(text,uuid,text),public.rex_operational_alerts(uuid) to service_role;
create function public.fiscal_batch_summary(p_batch uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare enrolled boolean;result jsonb;
begin
 if not exists(select 1 from public.fiscal_batches b join public.tenants t on t.id=b.tenant_id where b.id=p_batch and t.owner_user_id=auth.uid()) then raise exception 'Unavailable' using errcode='42501';end if;
 select exists(select 1 from public.invoice_email_batches where batch_id=p_batch) into enrolled;
 select jsonb_build_object('total',count(*),'authorized',count(*) filter(where o.status='authorized'),
 'pending',count(*) filter(where o.status in ('queued','preparing','sending','reconciling')),
 'attention',count(*) filter(where o.status in ('blocked','uncertain','rejected','intervention')),
 'cancelled',count(*) filter(where o.status='cancelled'),'emailRequested',enrolled,
 'emailAccepted',count(*) filter(where e.status='accepted'),
 'emailPending',count(*) filter(where e.status in ('queued','processing') or (enrolled and o.status='authorized' and e.id is null)),
 'emailAttention',count(*) filter(where e.status in ('failed','blocked','uncertain')))
 into result from public.fiscal_operations o left join public.invoice_email_deliveries e on e.operation_id=o.id where o.batch_id=p_batch;
 return result;
end$$;
revoke all on function public.fiscal_batch_summary(uuid) from public,anon,authenticated;
grant execute on function public.fiscal_batch_summary(uuid) to authenticated;
commit;
