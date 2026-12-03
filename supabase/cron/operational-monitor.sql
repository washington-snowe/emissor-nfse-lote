-- Install AFTER migration31 and deployment of the monitor endpoint.
begin;
create or replace function private.tick_operational_monitor() returns void language plpgsql security definer set search_path='' as $$
declare endpoint text; secret text;
begin
 select decrypted_secret into endpoint from vault.decrypted_secrets where name='nfse_email_worker_url';
 select decrypted_secret into secret from vault.decrypted_secrets where name='nfse_email_worker_secret';
 if endpoint is null or endpoint !~ '^https://[a-z0-9][a-z0-9.-]+/api/jobs/email$' or secret is null or length(secret)<32 then return;end if;
 perform net.http_post(url:=endpoint,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||secret,'x-rexnotas-monitor','1'),body:='{}'::jsonb,timeout_milliseconds:=5000);
end$$;
revoke all on function private.tick_operational_monitor() from public,anon,authenticated,service_role;
select cron.schedule('rex-operational-monitor','*/5 * * * *','select private.tick_operational_monitor()');
commit;
