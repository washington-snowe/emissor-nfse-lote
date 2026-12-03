begin;

insert into auth.users (id,email,email_confirmed_at,banned_until)
select ('d0000000-0000-4000-8000-00000000000'||i)::uuid,
  'owner'||i||'@example.com',
  case when i <> 2 then now() end,
  case when i = 3 then now()+interval '1 day' end
from generate_series(1,5) i;

insert into public.tenants(owner_user_id)
select id from auth.users where id::text like 'd0000000-%';

insert into public.companies(tenant_id,cnpj,legal_name,tax_regime)
select id,'11222333000181','Fixture','mei' from public.tenants
where owner_user_id::text like 'd0000000-%' and owner_user_id::text not like '%4';

insert into public.companies(tenant_id,cnpj,legal_name,tax_regime)
select id,'19131243000197','Second company','simples' from public.tenants
where owner_user_id = 'd0000000-0000-4000-8000-000000000001';

do $$
begin
  if has_function_privilege('anon','public.reserve_shopee_deadline_email(date,uuid)','execute')
    or has_function_privilege('authenticated','public.reserve_shopee_deadline_email(date,uuid)','execute')
    or has_function_privilege('authenticated','public.count_shopee_deadline_email(date)','execute')
    or has_function_privilege('authenticated','public.finish_shopee_deadline_email(date,uuid,text,text)','execute')
  then raise exception 'Campaign is accessible to a browser role'; end if;
end $$;

set role service_role;
do $$
declare
  deadline date := (now() at time zone 'America/Sao_Paulo')::date;
  first_user record;
begin
  if public.count_shopee_deadline_email(deadline) <> 2 then raise exception 'Wrong audience'; end if;
  if exists (select 1 from public.reserve_shopee_deadline_email(deadline, 'd0000000-0000-4000-8000-000000000002'))
  then raise exception 'Targeting bypassed the audience'; end if;
  select * into first_user from public.reserve_shopee_deadline_email(deadline, 'd0000000-0000-4000-8000-000000000001');
  if first_user.email is distinct from 'owner1@example.com' then raise exception 'Expected confirmed login email'; end if;
  if not public.finish_shopee_deadline_email(deadline,first_user.user_id,'accepted','mock-ref')
    or public.finish_shopee_deadline_email(deadline,first_user.user_id,'uncertain',null)
  then raise exception 'Invalid completion transitions'; end if;
  if (select email from public.reserve_shopee_deadline_email(deadline)) is distinct from 'owner5@example.com'
    or exists (select 1 from public.reserve_shopee_deadline_email(deadline))
  then raise exception 'Duplicate or missing reservation'; end if;
  if exists (select 1 from public.reserve_shopee_deadline_email(deadline - 32))
  then raise exception 'Expired campaign allowed'; end if;
end $$;
reset role;

rollback;
