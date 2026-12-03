"""Operational scheduler test in disposable PostgreSQL; no hosted DB or HTTP."""
import subprocess,time,uuid
from pathlib import Path
root=Path(__file__).resolve().parents[2]
docker=['docker','--host=unix:///var/run/docker.sock'];name='rex-scheduler-'+uuid.uuid4().hex[:10]
image='postgres@sha256:665dc7b37ac52a17e298511414c21d23ffa4e6a6ef6225b3e5d59c7afb35e994'
def run(*args,source=None):
 return subprocess.run(docker+list(args),input=source,text=True,capture_output=True,check=True).stdout
def sql(s):return run('exec','-i',name,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-At',source=s)
try:
 run('run','-d','--name',name,'-e','POSTGRES_HOST_AUTH_METHOD=trust',image)
 for _ in range(80):
  try:
   if run('exec',name,'cat','/proc/1/comm').strip()=='postgres':sql('select 1');break
  except subprocess.CalledProcessError:pass
  time.sleep(.25)
 else:raise RuntimeError('Disposable PostgreSQL startup failed')
 sql("""create role anon;create role authenticated;create role service_role;
 create schema private;create schema vault;create schema net;create schema cron;
 create table public.fiscal_operations(id int,status text,next_run_at timestamptz);
 create table private.fiscal_execution(operation_id int,lease_until timestamptz);
 create table public.invoice_email_deliveries(id int,status text);
 create table private.invoice_email_execution(delivery_id int,lease_until timestamptz);
 create table private.calls(id serial);create table private.email_ready(ready boolean);
 insert into private.email_ready values(false);
 create function public.invoice_email_ready(uuid) returns boolean language sql as 'select ready from private.email_ready';
 create table vault.decrypted_secrets(name text,decrypted_secret text);
 insert into vault.decrypted_secrets values('nfse_email_worker_url','https://worker.example/api/jobs/email'),('nfse_email_worker_secret',repeat('synthetic',8));
 create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns bigint language plpgsql as $$begin insert into private.calls default values;return 1;end$$;
 create function cron.schedule(text,text,text) returns bigint language sql as 'select 1::bigint';""")
 sql((root/'supabase/cron/workflow-worker.sql').read_text())
 def check(expected):
  sql('select private.tick_invoice_email()')
  actual=int(sql('select count(*) from private.calls').strip())
  assert actual==expected,(actual,expected)
 check(0)
 sql("insert into public.fiscal_operations values(1,'queued',now()-interval '1 day')")
 check(1) # Fiscal recovery must work without any email ready.
 sql("insert into private.fiscal_execution values(1,now()+interval '1 minute')")
 check(1) # Active lease must not keep waking duplicate workers.
 sql("update private.fiscal_execution set lease_until=now()-interval '1 second'")
 check(2)
 sql("update public.fiscal_operations set status='intervention'")
 check(2) # No automatic reset of intervention or transmission counters.
 sql("update private.email_ready set ready=true")
 check(3)
 sql("insert into public.invoice_email_deliveries values(1,'processing');insert into private.invoice_email_execution values(1,now()+interval '1 minute')")
 check(3)
 sql("update public.fiscal_operations set status='queued'")
 check(4) # Active email delivery must not starve the fiscal queue.
 sql("delete from vault.decrypted_secrets where name='nfse_email_worker_secret'")
 check(4)
 assert sql("select has_function_privilege('authenticated','private.tick_invoice_email()','execute')").strip()=='f'
 sql("insert into vault.decrypted_secrets values('nfse_email_worker_secret',repeat('synthetic',8));")
 sql("create or replace function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns bigint language plpgsql as $$begin assert headers->>'x-rexnotas-monitor'='1';insert into private.calls default values;return 1;end$$;")
 sql((root/'supabase/cron/operational-monitor.sql').read_text())
 sql("update private.email_ready set ready=false;update public.fiscal_operations set status='intervention';select private.tick_operational_monitor();")
 assert int(sql('select count(*) from private.calls').strip())==5
 assert sql("select has_function_privilege('authenticated','private.tick_operational_monitor()','execute')").strip()=='f'
 print('Scheduler: 10 checks passed; fiscal-only, email-only, empty, active/expired leases, intervention, missing secret and permissions. No HTTP.')
finally:
 subprocess.run(docker+['rm','-f',name],capture_output=True)
