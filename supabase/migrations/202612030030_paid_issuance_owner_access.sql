begin;

alter table private.rex_admin add constraint rex_admin_owner_email
 check (email = 'whashingtonexpedito@gmail.com');
create or replace function private.is_rex_admin(p_actor uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.rex_admin a join auth.users u on u.id=a.user_id
 where a.user_id=p_actor and a.email='whashingtonexpedito@gmail.com'
 and lower(u.email)=a.email and u.email_confirmed_at is not null
 and coalesce(u.banned_until,'-infinity')<=now());
$$;

create function private.can_issue_notes(p_tenant uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.tenants t join auth.users u on u.id=t.owner_user_id
 where t.id=p_tenant and u.email_confirmed_at is not null
 and coalesce(u.banned_until,'-infinity')<=now()
 and (private.is_rex_admin(t.owner_user_id) or exists(
 select 1 from public.account_subscriptions s where s.tenant_id=t.id and s.livemode
 and s.status='active' and s.period_start<=now() and s.period_end>now()
 and exists(select 1 from public.billing_payments p where p.subscription_id=s.id
 and p.tenant_id=t.id and p.livemode and p.status='paid' and p.paid_at is not null
 and p.cash_cents>p.refunded_cents))));
$$;
revoke all on function private.can_issue_notes(uuid) from public,anon,authenticated,service_role;

create function public.rex_issuance_access() returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('allowed',coalesce(private.can_issue_notes(t.id),false),
 'unlimited',private.is_rex_admin(auth.uid())) from (select 1) x
 left join public.tenants t on t.owner_user_id=auth.uid();
$$;
revoke all on function public.rex_issuance_access() from public,anon,authenticated;
grant execute on function public.rex_issuance_access() to authenticated;

create function private.enforce_paid_issuance() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not private.can_issue_notes(new.tenant_id) then
  raise exception 'BILLING_PLAN_REQUIRED' using errcode='55000';
 end if;
 return new;
end;
$$;
revoke all on function private.enforce_paid_issuance() from public,anon,authenticated,service_role;
-- Business setup/import endpoints cannot be used to bypass the paid workspace.
create trigger company_paid_access before insert on public.companies
 for each row execute function private.enforce_paid_issuance();
create trigger certificate_paid_access before insert on public.company_certificates
 for each row execute function private.enforce_paid_issuance();
create trigger fiscal_profile_paid_access before insert on public.company_fiscal_profiles
 for each row execute function private.enforce_paid_issuance();
create trigger report_import_paid_access before insert on public.report_imports
 for each row execute function private.enforce_paid_issuance();
create trigger report_review_paid_access before insert on public.report_reviews
 for each row execute function private.enforce_paid_issuance();
create trigger fiscal_batch_paid_access before insert on public.fiscal_batches
 for each row execute function private.enforce_paid_issuance();
create trigger fiscal_operation_paid_insert before insert on public.fiscal_operations
 for each row execute function private.enforce_paid_issuance();
create trigger fiscal_transmission_paid_access before update of transmit_count on public.fiscal_operations
 for each row when (new.transmit_count>old.transmit_count)
 execute function private.enforce_paid_issuance();

alter table private.billing_usage drop constraint billing_usage_status_check;
alter table private.billing_usage add constraint billing_usage_status_check
 check(status in ('included','pending','unconfigured','batched','free_credit','owner_exempt'));

create or replace function private.record_billable_authorization() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  operation public.fiscal_operations;
  subscription public.account_subscriptions;
  plan public.billing_plans;
  month tstzrange;
  used bigint;
  credit_id uuid;
begin
  select * into operation from public.fiscal_operations where id = new.operation_id;
  if operation.environment <> 'production' or new.environment <> 'production' then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended(operation.tenant_id::text, 44));
  if exists (select 1 from private.billing_usage where operation_id = operation.id) then return new; end if;

  if private.is_rex_admin((select owner_user_id from public.tenants where id=operation.tenant_id)) then
    insert into private.billing_usage(operation_id,tenant_id,authorized_at,status)
    values(operation.id,operation.tenant_id,new.created_at,'owner_exempt');
    return new;
  end if;
  select * into subscription from public.account_subscriptions
    where tenant_id = operation.tenant_id and livemode and status = 'active'
    and period_start <= new.created_at and period_end > new.created_at order by created_at desc limit 1;
  month := private.billing_month(coalesce(subscription.billing_anchor, subscription.period_start), new.created_at);
  if subscription.id is not null and month is not null then
    select * into plan from public.billing_plans where code = subscription.plan_code;
    select count(*) into used from private.billing_usage where tenant_id = operation.tenant_id and subscription_id is not null
      and authorized_at >= lower(month) and authorized_at < upper(month);
    if used < plan.included_notes then
      insert into private.billing_usage(operation_id, tenant_id, subscription_id, authorized_at, month_start, month_end, status)
        values (operation.id, operation.tenant_id, subscription.id, new.created_at, lower(month), upper(month), 'included');
      return new;
    end if;
  end if;

  select g.id into credit_id from private.note_credit_grants g
    where g.tenant_id = operation.tenant_id and g.remaining > 0 and g.created_at <= new.created_at
    order by g.created_at, g.id limit 1 for update;
  if credit_id is not null then
    update private.note_credit_grants set remaining = remaining - 1 where id = credit_id;
    insert into private.note_credit_usage(operation_id, grant_id, authorized_at) values (operation.id, credit_id, new.created_at);
    insert into private.billing_usage(operation_id, tenant_id, authorized_at, status)
      values (operation.id, operation.tenant_id, new.created_at, 'free_credit');
  elsif subscription.id is null or month is null then
    insert into private.billing_usage(operation_id, tenant_id, authorized_at, status)
      values (operation.id, operation.tenant_id, new.created_at, 'unconfigured');
  else
    insert into private.billing_usage(operation_id, tenant_id, subscription_id, authorized_at, month_start, month_end, unit_cents, unit_subcents, status)
      values (operation.id, operation.tenant_id, subscription.id, new.created_at, lower(month), upper(month),
        coalesce(plan.overage_cents, 0), coalesce(plan.overage_units, 0), 'pending');
  end if;
  return new;
end;
$$;


commit;
