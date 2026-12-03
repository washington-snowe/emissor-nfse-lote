begin;

-- This is a communication ledger, not a fiscal delivery or an emission.
create table private.shopee_deadline_email_log (
  deadline date not null,
  user_id uuid not null,
  status text not null default 'reserved'
    check (status in ('reserved', 'accepted', 'uncertain', 'refused', 'invalid_address')),
  provider_id text check (char_length(provider_id) between 1 and 250),
  created_at timestamptz not null default now(),
  primary key (deadline, user_id),
  check ((status = 'accepted') = (provider_id is not null))
);
alter table private.shopee_deadline_email_log enable row level security;
revoke all on private.shopee_deadline_email_log from public, anon, authenticated, service_role;

-- Expose only confirmed account addresses, never company or seller addresses.
create view private.shopee_deadline_email_audience as
  select t.owner_user_id as user_id, u.email::text as email
  from public.tenants t
  join auth.users u on u.id = t.owner_user_id
  where u.email_confirmed_at is not null and nullif(trim(u.email), '') is not null
    and (u.banned_until is null or u.banned_until <= now())
    and exists (select 1 from public.companies c where c.tenant_id = t.id);
revoke all on private.shopee_deadline_email_audience from public, anon, authenticated, service_role;

create function public.count_shopee_deadline_email(p_deadline date)
returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from private.shopee_deadline_email_audience a
  where not exists (select 1 from private.shopee_deadline_email_log l
    where l.deadline = p_deadline and l.user_id = a.user_id);
$$;

create function public.reserve_shopee_deadline_email(p_deadline date, p_user uuid default null)
returns table(user_id uuid, email text) language sql volatile security definer set search_path = '' as $$
  with candidate as materialized (
    select a.user_id, a.email
    from private.shopee_deadline_email_audience a
    join public.tenants t on t.owner_user_id = a.user_id
    where (now() at time zone 'America/Sao_Paulo')::date between date_trunc('month', p_deadline::timestamp)::date and p_deadline
      and (p_user is null or a.user_id = p_user)
      and not exists (select 1 from private.shopee_deadline_email_log l
        where l.deadline = p_deadline and l.user_id = a.user_id)
    order by a.user_id
    limit 1
    for update of t skip locked
  ), reservation as (
    insert into private.shopee_deadline_email_log (deadline, user_id)
      select p_deadline, c.user_id from candidate c
      on conflict (deadline, user_id) do nothing
      returning shopee_deadline_email_log.user_id
  )
  select c.user_id, c.email from candidate c join reservation r on r.user_id = c.user_id;
$$;

create function public.finish_shopee_deadline_email(p_deadline date, p_user uuid, p_status text, p_provider_id text)
returns boolean language sql volatile security definer set search_path = '' as $$
  with completed as (
    update private.shopee_deadline_email_log
    set status = p_status, provider_id = p_provider_id
    where deadline = p_deadline and user_id = p_user and status = 'reserved'
      and p_status in ('accepted', 'uncertain', 'refused', 'invalid_address')
    returning 1
  )
  select exists (select 1 from completed);
$$;

revoke all on function public.count_shopee_deadline_email(date), public.reserve_shopee_deadline_email(date, uuid),
  public.finish_shopee_deadline_email(date, uuid, text, text) from public, anon, authenticated;
grant execute on function public.count_shopee_deadline_email(date), public.reserve_shopee_deadline_email(date, uuid),
  public.finish_shopee_deadline_email(date, uuid, text, text) to service_role;

commit;
