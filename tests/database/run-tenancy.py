"""Exercise the real migration in an isolated PostgreSQL; never connects to the hosted project."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import os
import re
import secrets
import subprocess
import time
import uuid
import json

ROOT = Path(__file__).resolve().parents[2]
IMAGE = "postgres@sha256:665dc7b37ac52a17e298511414c21d23ffa4e6a6ef6225b3e5d59c7afb35e994"
DOCKER = ["docker", "--host=unix:///var/run/docker.sock"]
CONTAINER = "nfse-tenancy-test-" + uuid.uuid4().hex[:12]
env = dict(os.environ)
for name in ["DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_TLS", "DOCKER_TLS_VERIFY", "DOCKER_CERT_PATH"]:
    env.pop(name, None)


def docker(*args, source=None, check=True):
    result = subprocess.run(DOCKER + list(args), input=source, text=True, capture_output=True, env=env, timeout=120)
    if check and result.returncode:
        raise RuntimeError(result.stderr.strip() or "Docker command failed")
    return result


def sql(source, user="postgres"):
    return docker("exec", "-i", CONTAINER, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", user, "-d", "postgres", source=source).stdout


started = False
try:
    docker("info", "--format", "{{.ServerVersion}}")
    if docker("image", "inspect", IMAGE, check=False).returncode:
        docker("pull", IMAGE)
    env["POSTGRES_PASSWORD"] = secrets.token_urlsafe(32)
    docker("run", "--detach", "--name", CONTAINER, "--network", "none", "-e", "POSTGRES_PASSWORD", IMAGE)
    started = True
    env.pop("POSTGRES_PASSWORD", None)
    for attempt in range(30):
        if not docker("exec", CONTAINER, "pg_isready", "-h", "127.0.0.1", "-U", "postgres", check=False).returncode:
            break
        time.sleep(1)
    else:
        raise RuntimeError("PostgreSQL did not become ready")

    print("PostgreSQL", sql("show server_version;").strip())
    sql((ROOT / "tests/database/bootstrap.sql").read_text())
    for migration in sorted((ROOT / "supabase/migrations").glob("*.sql")):
        if migration.name >= "202612030030_": continue
        sql(migration.read_text())
    sql((ROOT / "tests/database/shopee-deadline-email.sql").read_text())
    print("Shopee reminder: expected audience, service-only reservation, duplicate prevention and expiry")
    diagnostic = sql((ROOT / "supabase/diagnostics/standalone-status.sql").read_text()).strip()
    assert diagnostic == "t|t|t|t|t|t|t|t", "Standalone migration diagnostic differs from the applied migration"
    print("Standalone migration metadata diagnostic: all 8 checks passed")
    output = sql((ROOT / "tests/database/tenancy.sql").read_text(), "tenant_test_client")
    match = re.search(r"^ASSERTIONS=(\d+)$", output, re.M)
    assert match and int(match[1]) >= 25, "Isolation assertions did not complete"
    print(f"RLS/privileges/identity: {match[1]} assertions passed")
    companies = sql((ROOT / "tests/database/companies.sql").read_text(), "tenant_test_client")
    company_count = re.search(r"^COMPANY_ASSERTIONS=(\d+)$", companies, re.M)
    assert company_count and int(company_count[1]) >= 18, "Company isolation assertions did not complete"
    print(f"Companies/lookup quota: {company_count[1]} assertions passed")
    imports = sql((ROOT / "tests/database/imports.sql").read_text())
    import_count = re.search(r"^IMPORT_ASSERTIONS=(\d+)$", imports, re.M)
    assert import_count and int(import_count[1]) >= 25, "Import workflow assertions did not complete"
    print(f"Imports/queue/fencing: {import_count[1]} assertions passed")
    certificates = sql((ROOT / "tests/database/certificates.sql").read_text())
    certificate_count = re.search(r"^CERTIFICATE_ASSERTIONS=(\d+)$", certificates, re.M)
    assert certificate_count and int(certificate_count[1]) >= 13, "Certificate privilege assertions did not complete"
    print(f"Certificate metadata/privileges: {certificate_count[1]} assertions passed (live Vault not tested)")
    fiscal_access = sql((ROOT / "tests/database/fiscal-access.sql").read_text())
    access_count = re.search(r"^FISCAL_ACCESS_ASSERTIONS=(\d+)$", fiscal_access, re.M)
    assert access_count and int(access_count[1]) >= 9, "Fiscal metadata privilege assertions did not complete"
    print(f"Fiscal access metadata: {access_count[1]} assertions passed (no live fiscal request)")
    profiles = sql((ROOT / "tests/database/fiscal-profiles.sql").read_text())
    profile_count = re.search(r"^PROFILE_ASSERTIONS=(\d+)$", profiles, re.M)
    assert profile_count and int(profile_count[1]) >= 17, "Fiscal profile assertions did not complete"
    print(f"Fiscal profiles/versioning/isolation: {profile_count[1]} assertions passed")
    profile_dates = re.search(r"^PROFILE_DATE_ASSERTIONS=(\d+)$", profiles, re.M)
    assert profile_dates and int(profile_dates[1]) == 4, "Profile date correction assertions did not complete"
    print(f"Profile date correction/history/hash/fencing: {profile_dates[1]} assertions passed")
    reviews = sql((ROOT / "tests/database/report-reviews.sql").read_text())
    review_count = re.search(r"^REVIEW_ASSERTIONS=(\d+)$", reviews, re.M)
    assert review_count and int(review_count[1]) >= 20, "Report review assertions did not complete"
    print(f"Report reviews/confirmation/integrity: {review_count[1]} assertions passed")
    partial = sql((ROOT / "tests/database/partial-reviews.sql").read_text())
    partial_count = re.search(r"^PARTIAL_ASSERTIONS=(\d+)$", partial, re.M)
    assert partial_count and int(partial_count[1]) >= 26, "Partial review/archive assertions did not complete"
    print(f"Partial selection/archive/replay/isolation: {partial_count[1]} assertions passed")
    fiscal_queue = sql((ROOT / "tests/database/fiscal-queue.sql").read_text())
    fiscal_queue_count = re.search(r"^FISCAL_QUEUE_ASSERTIONS=(\d+)$", fiscal_queue, re.M)
    assert fiscal_queue_count and int(fiscal_queue_count[1]) >= 30, "Fiscal queue assertions did not complete"
    print(f"Fiscal queue/deduplication/fencing/reconciliation: {fiscal_queue_count[1]} assertions passed (synthetic state fixtures)")
    access = sql((ROOT / "tests/database/authenticated-access.sql").read_text())
    access_count = re.search(r"^ACCESS_ASSERTIONS=(\d+)$", access, re.M)
    assert access_count and int(access_count[1]) >= 40, "Authenticated access assertions did not complete"
    print(f"Password-session access/isolation: {access_count[1]} assertions passed (Auth gateway claims simulated)")

    for filename, marker, minimum in [("account-navigation.sql", "NAVIGATION_ASSERTIONS", 18), ("billing.sql", "BILLING_ASSERTIONS", 25), ("billing-usage.sql", "USAGE_ASSERTIONS", 15), ("admin-credits.sql", "CREDIT_ASSERTIONS", 20), ("automatic-certificate-checks.sql", "AUTOMATIC_ASSERTIONS", 25), ("invoice-emails.sql", "EMAIL_ASSERTIONS", 20), ("email-provider-tests.sql", "PROVIDER_TEST_ASSERTIONS", 30)]:
        result = sql((ROOT / "tests/database" / filename).read_text())
        matched = re.search(r"^" + marker + r"=(\d+)$", result, re.M)
        assert matched and int(matched[1]) >= minimum, "Account/billing assertions did not complete"
        print(f"{marker}: {matched[1]} assertions passed (provider/Auth boundaries synthetic)")

    production = sql('begin;\n' + (ROOT / 'tests/database/production-fixture.sql').read_text() + '\n' + (ROOT / 'tests/database/production-reports.sql').read_text() + '\nrollback;')
    production_count = re.search(r'^PRODUCTION_ASSERTIONS=(\d+)$', production, re.M)
    assert production_count and int(production_count[1]) >= 40, 'Production/report/DANFSe assertions did not complete'
    print(f'Production/report/DANFSe: {production_count[1]} assertions passed (synthetic state only; no fiscal request)')
    individual = sql('begin;\n' + (ROOT / 'tests/database/production-fixture.sql').read_text() + '\n' + (ROOT / 'tests/database/standalone-production.sql').read_text() + '\nrollback;')
    individual_count = re.search(r'^STANDALONE_PRODUCTION_ASSERTIONS=(\d+)$', individual, re.M)
    assert individual_count and int(individual_count[1]) >= 24, 'Individual production consent assertions did not complete'
    print(f'Individual production/consent/isolation: {individual_count[1]} assertions passed (no fiscal or email request)')

    # Only in the disposable test database: slow concurrent INSERTs to expose uniqueness races.
    sql("""
      create function public.test_slow_insert() returns trigger language plpgsql as $$
      begin perform pg_sleep(0.3); return new; end; $$;
      create trigger test_slow_insert before insert on public.tenants
        for each row execute function public.test_slow_insert();
    """)

    def bootstrap(_):
        output = sql("""
          set role authenticated;
          set request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
          select public.ensure_tenant();
        """, "tenant_test_client")
        return output.strip()

    with ThreadPoolExecutor(max_workers=8) as pool:
        ids = list(pool.map(bootstrap, range(8)))
    assert len(set(ids)) == 1 and re.fullmatch(r"[0-9a-f-]{36}", ids[0]), "Concurrent calls produced different tenants"
    assert sql("select count(*) from public.tenants where owner_user_id='00000000-0000-4000-8000-000000000003';").strip() == "1"
    print("Concurrency: 8 simultaneous bootstraps, 1 tenant")

    company = sql("""
      set role authenticated;
      set request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003"}';
      insert into public.companies(cnpj,legal_name,tax_regime) values('12ABC34501DE35','Import concurrency fixture','mei') returning id;
    """, "tenant_test_client").strip()
    assert re.fullmatch(r"[0-9a-f-]{36}", company)

    def register_import(_):
        return sql(f"""
          set role service_role;
          select public.register_report('00000000-0000-4000-8000-000000000003','{company}','concurrency.csv','Y29uY3VycmVudA==')->>'id';
        """).strip()

    with ThreadPoolExecutor(max_workers=8) as pool:
        imported = list(pool.map(register_import, range(8)))
    assert len(set(imported)) == 1 and re.fullmatch(r"[0-9a-f-]{36}", imported[0]), "Concurrent source registrations duplicated imports"
    assert sql(f"select count(*) from public.work_jobs where import_id='{imported[0]}';").strip() == "1"
    assert sql(f"select requests from private.operation_limits where tenant_id='{ids[0]}' and operation='register_report';").strip() == "1"
    print("Import concurrency: 8 registrations, 1 source, 1 job, 1 quota unit")

    def claim_import(_):
        return sql(f"set role service_role; select count(*) from public.claim_report_jobs('{ids[0]}',1);").strip()

    with ThreadPoolExecutor(max_workers=8) as pool:
        claimed = list(pool.map(claim_import, range(8)))
    assert claimed.count("1") == 1 and claimed.count("0") == 7, "Concurrent workers claimed the same active lease"
    print("Queue concurrency: 8 workers, 1 exclusive lease")

    def save_profile(_):
        result = docker("exec", "-i", CONTAINER, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres", source=f"""
          set role service_role;
          select public.save_fiscal_profile('00000000-0000-4000-8000-000000000003','{company}',0,
            '{{"simplesOption":"2","issuerMunicipality":"3550308","series":"00001"}}','synthetic concurrency test','2026-01-01')->>'version';
        """, check=False)
        if result.returncode:
            assert 'Fiscal profile changed' in result.stderr, "Unexpected concurrent profile failure"
            return "stale"
        return result.stdout.strip()

    with ThreadPoolExecutor(max_workers=8) as pool:
        versions = list(pool.map(save_profile, range(8)))
    assert versions.count("1") == 1 and versions.count("stale") == 7, "Concurrent edits overwrote a profile version"
    assert sql(f"select count(*) from public.company_fiscal_profiles where company_id='{company}';").strip() == "1"
    print("Fiscal profile concurrency: 8 competing edits, 1 new version, 7 stale edits blocked")

    sql(f"""
      select public.finish_report_job(j.id,j.lease_token,jsonb_build_object('review',jsonb_build_object(
        'source',jsonb_build_object('fileSha256',r.file_sha256,'adapterId','shopee-seller-monthly-csv','adapterVersion','1'),
        'fiscalStatus','not_evaluated','rows','[{{"location":{{"row":2}},"currency":"BRL","amount":"1.00"}}]'::jsonb),
        'reportedSellers','[{{}}]'::jsonb)) from public.work_jobs j join public.report_imports r on r.id=j.import_id
        where r.id='{imported[0]}';
    """)
    profile_id = sql(f"select id from public.company_fiscal_profiles where company_id='{company}' order by version desc limit 1;").strip()
    review_snapshot = sql(f"""
      select jsonb_build_object('contractVersion',1,'environment','homologation','companyId',c.id,'issuerCnpj',c.cnpj,
        'importId',r.id,'fileSha256',r.file_sha256,'profileId',p.id,'profileSha256',p.configuration_sha256,'profileVersion',p.version,
        'competenceDate','2026-10-31','commissionType','Synthetic concurrency test','evidenceReference','Synthetic reference',
        'recipientRoleConfirmed',true,'recipientChoice','single_recipient','grouping','per_row','sourceRows',1,'currency','BRL','total','1.00',
        'groups',jsonb_build_array(jsonb_build_object('sourceRows','[2]'::jsonb,'sourceClaims',jsonb_build_array(repeat('e',64)),
          'allocations','[{{"row":2,"amount":"1.00"}}]'::jsonb,'amount','1.00','recipient','{{"kind":"cnpj","document":"11222333000181","country":"BR","legalName":"Synthetic concurrency fixture"}}'::jsonb)))
      from public.report_imports r join public.companies c on c.id=r.company_id join public.company_fiscal_profiles p on p.id='{profile_id}'
      where r.id='{imported[0]}';
    """).strip().replace("'", "''")

    def prepare_review(_):
        result = docker("exec", "-i", CONTAINER, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres", source=f"""
          set role service_role;
          select public.save_report_review('00000000-0000-4000-8000-000000000003','{imported[0]}','{profile_id}',0,'{review_snapshot}')->>'version';
        """, check=False)
        if result.returncode:
            assert 'Review changed' in result.stderr, "Unexpected concurrent review failure"
            return "stale"
        return result.stdout.strip()

    with ThreadPoolExecutor(max_workers=8) as pool:
        prepared = list(pool.map(prepare_review, range(8)))
    assert prepared.count("1") == 1 and prepared.count("stale") == 7, "Concurrent preparation overwrote a review"
    review_id, review_hash = sql(f"select id||'|'||snapshot_sha256 from public.report_reviews where import_id='{imported[0]}';").strip().split('|')

    def confirm_review(_):
        return sql(f"set role service_role; select public.confirm_report_review('00000000-0000-4000-8000-000000000003','{review_id}','{review_hash}');").strip()

    with ThreadPoolExecutor(max_workers=8) as pool:
        confirmations = list(pool.map(confirm_review, range(8)))
    assert len(set(confirmations)) == 1 and re.fullmatch(r"[0-9a-f-]{36}", confirmations[0]), "Repeated confirmation created different proof records"
    assert sql(f"select count(*) from public.review_confirmations where review_id='{review_id}';").strip() == "1"
    print("Review concurrency: 8 competing preparations, 1 version; 8 confirmations, 1 proof record")

    # Same legal issuer registered in two tenants must share a sequence without sharing business data.
    fiscal_a = json.loads(sql("""select jsonb_build_object('company',c.id,'tenant',c.tenant_id,'profile',p.id,'hash',p.configuration_sha256,'configuration',p.configuration)
      from public.companies c join public.tenants t on t.id=c.tenant_id join lateral
      (select * from public.company_fiscal_profiles where company_id=c.id order by version desc limit 1) p on true
      where t.owner_user_id='00000000-0000-4000-8000-000000000001';""").strip())
    company_b = sql("select c.id from public.companies c join public.tenants t on t.id=c.tenant_id where t.owner_user_id='00000000-0000-4000-8000-000000000002';").strip()
    sql(f"""select public.save_fiscal_profile('00000000-0000-4000-8000-000000000002','{company_b}',0,
      '{{"simplesOption":"3","issuerMunicipality":"3550308","series":"00002"}}','Synthetic shared counter test','2026-01-01');""")
    sql(f"""insert into public.company_certificates(id,tenant_id,company_id,subject_cnpj,fingerprint,serial_number,valid_from,valid_until,created_by)
      select gen_random_uuid(),tenant_id,id,cnpj,repeat('c',64),'Synthetic concurrency certificate',now()-interval '1 day',now()+interval '1 day','00000000-0000-4000-8000-000000000002'
      from public.companies where id='{company_b}';""")
    fiscal_b = json.loads(sql(f"""select jsonb_build_object('company',c.id,'tenant',c.tenant_id,'profile',p.id,'hash',p.configuration_sha256,'configuration',p.configuration)
      from public.companies c join public.company_fiscal_profiles p on p.company_id=c.id where c.id='{company_b}';""").strip())
    counter_before = int(sql("select next_number from private.dps_counters where issuer_cnpj='11222333000181' and series='00002';").strip())

    def fiscal_enqueue(index, *, request_id=None, reference=None):
        owner = fiscal_a if index % 2 == 0 else fiscal_b
        actor = '00000000-0000-4000-8000-000000000001' if index % 2 == 0 else '00000000-0000-4000-8000-000000000002'
        data = json.dumps({'amount': '1.00', 'competenceDate': '2026-10-31', 'commissionType': 'Synthetic concurrency test',
          'reference': reference or f'Synthetic distinct payment {index}',
          'recipient': {'kind': 'cnpj', 'document': '11444777000161', 'country': 'BR', 'legalName': 'Synthetic recipient'}}).replace("'", "''")
        configuration = json.dumps(owner['configuration']).replace("'", "''")
        return sql(f"""set role service_role; select public.enqueue_standalone_fiscal('{actor}','{owner['company']}','{owner['profile']}',
          '{owner['hash']}','{request_id or uuid.uuid4()}','{data}','{configuration}')->>'id';""").strip()

    with ThreadPoolExecutor(max_workers=8) as pool:
        distinct_batches = list(pool.map(fiscal_enqueue, range(8)))
    assert len(set(distinct_batches)) == 8, "Distinct payments were conflated"
    counter_after = int(sql("select next_number from private.dps_counters where issuer_cnpj='11222333000181' and series='00002';").strip())
    assert counter_after == counter_before, "Unverified queued operations touched shared issuer sequence"
    def claim_identity(_):
        job = json.loads(sql("set role service_role; select j from public.claim_fiscal_jobs(null,1) j;").strip())
        cert = sql(f"select id from public.company_certificates where company_id='{job['company_id']}' and status='active';").strip()
        sql(f"set role service_role; select public.record_fiscal_transport('{job['id']}','{job['lease_token']}','{cert}');")
        return json.loads(sql(f"set role service_role; select public.reserve_fiscal_identity('{job['id']}','{job['lease_token']}','{cert}');").strip())
    with ThreadPoolExecutor(max_workers=8) as pool:
        reserved = list(pool.map(claim_identity, range(8)))
    assert len({item['id'] for item in reserved}) == 8, "Shared issuer sequence collided across verified tenants"
    counter_verified = int(sql("select next_number from private.dps_counters where issuer_cnpj='11222333000181' and series='00002';").strip())
    assert counter_verified - counter_before == 8, "Verified reservations did not advance shared sequence exactly once"
    # A second tenant can prepare privately, but after A1 verification the same legal payment cannot reserve twice.
    duplicate_batch = fiscal_enqueue(1, reference='Synthetic distinct payment 0')
    duplicate_job = json.loads(sql(f"set role service_role; select j from public.claim_fiscal_jobs('{fiscal_b['tenant']}',1) j;").strip())
    duplicate_cert = sql(f"select id from public.company_certificates where company_id='{company_b}' and status='active';").strip()
    sql(f"set role service_role; select public.record_fiscal_transport('{duplicate_job['id']}','{duplicate_job['lease_token']}','{duplicate_cert}');")
    duplicate_result = docker("exec", "-i", CONTAINER, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres", source=f"""
      set role service_role; select public.reserve_fiscal_identity('{duplicate_job['id']}','{duplicate_job['lease_token']}','{duplicate_cert}');
    """, check=False)
    assert duplicate_result.returncode and 'Verified source already reserved' in duplicate_result.stderr, "Verified duplicate payment escaped global reservation"
    assert sql(f"select batch_id='{duplicate_batch}' from public.fiscal_operations where id='{duplicate_job['id']}';").strip() == 't'
    assert int(sql("select next_number from private.dps_counters where issuer_cnpj='11222333000181' and series='00002';").strip()) == counter_verified
    sql(f"set role service_role; select public.release_fiscal_preparation('{duplicate_job['id']}','{duplicate_job['lease_token']}','source_duplicate');")
    same_request = str(uuid.uuid4())
    with ThreadPoolExecutor(max_workers=8) as pool:
        same_batches = list(pool.map(lambda _: fiscal_enqueue(0, request_id=same_request, reference='Synthetic repeated click'), range(8)))
    assert len(set(same_batches)) == 1, "Repeated clicks created more than one fiscal batch"
    same_operation = sql(f"select id from public.fiscal_operations where batch_id='{same_batches[0]}';").strip()
    sql(f"""select public.block_fiscal_dependencies('{fiscal_a['tenant']}',null,'transmission_disabled');
      select public.manage_fiscal_operation('00000000-0000-4000-8000-000000000001','{same_operation}','resume');""")

    def fiscal_claim(_):
        return sql(f"set role service_role; select count(*) from public.claim_fiscal_jobs('{fiscal_a['tenant']}',1);").strip()
    with ThreadPoolExecutor(max_workers=8) as pool:
        fiscal_leases = list(pool.map(fiscal_claim, range(8)))
    assert fiscal_leases.count('1') == 1 and fiscal_leases.count('0') == 7, "Fiscal operation leased by more than one worker"
    token, cert_id = sql(f"""select e.lease_token||'|'||c.id from public.fiscal_operations o
      join private.fiscal_execution e on e.operation_id=o.id join public.company_certificates c on c.company_id=o.company_id and c.status='active'
      where o.id='{same_operation}';""").strip().split('|')
    dps_id = json.loads(sql(f"set role service_role; select public.reserve_fiscal_identity('{same_operation}','{token}','{cert_id}');").strip())['id']

    def begin_fiscal(_):
        return sql(f"""set role service_role; select public.begin_fiscal_send_traced('{same_operation}','{token}','{cert_id}',
          'Synthetic DB concurrency only {dps_id}','BEGIN CERTIFICATE synthetic only');""").strip()
    with ThreadPoolExecutor(max_workers=8) as pool:
        begun = list(pool.map(begin_fiscal, range(8)))
    assert begun.count('t') == 1 and begun.count('f') == 7, "More than one worker obtained dispatch permission"
    assert sql(f"select transmit_count from public.fiscal_operations where id='{same_operation}';").strip() == '1'
    print("Fiscal concurrency: shared issuer sequence across two tenants; 8 clicks -> 1 operation; 8 workers -> 1 lease/dispatch intent")
    assert sql(f"select count(*)=1 and bool_and(details->>'phase'='intent') from private.fiscal_transport_diagnostics where operation_id='{same_operation}';").strip() == 't', 'Dispatch and diagnostic intent must commit atomically'
    def finish_transport(_):
        return sql(f"""set role service_role;select public.record_fiscal_transport_diagnostic('{same_operation}','{token}','submit',
          '{{"phase":"response","http":403,"format":"json_object","environment":"number_2","codes":["E0710"],"elapsedMs":900}}');""").strip()
    with ThreadPoolExecutor(max_workers=8) as pool:
        traces=list(pool.map(finish_transport,range(8)))
    assert traces.count('t') == 8
    assert sql(f"select count(*) from private.fiscal_transport_diagnostics where operation_id='{same_operation}';").strip() == '1'
    trace_source=f"select set_config('test.td_operation','{same_operation}',false);select set_config('test.td_token','{token}',false);"+(ROOT/'tests/database/fiscal-transport-diagnostics.sql').read_text()
    trace_result=sql(trace_source)
    trace_count=re.search(r'^TRANSPORT_ASSERTIONS=(\d+)$',trace_result,re.M)
    assert trace_count and int(trace_count[1])>=13
    print(f"Fiscal transport: {trace_count[1]} assertions; 8 concurrent final records -> 1 immutable trace; no HTTP")
    schema_source=f"select set_config('test.td_operation','{same_operation}',false);"+(ROOT/'tests/database/fiscal-schema-diagnostics.sql').read_text()
    schema_result=sql(schema_source)
    schema_count=re.search(r'^SCHEMA_ASSERTIONS=(\d+)$',schema_result,re.M)
    assert schema_count and int(schema_count[1])>=20
    print(f"Fiscal schema diagnostics: {schema_count[1]} assertions; private snapshot owner/quota and unchanged state; no HTTP")

    inline_source=f"select set_config('test.td_operation','{same_operation}',false);select set_config('test.td_token','{token}',false);"+(ROOT/'tests/database/inline-fiscal-receipt.sql').read_text()
    inline_result=sql(inline_source)
    inline_count=re.search(r'^INLINE_RECEIPT_ASSERTIONS=(\d+)$',inline_result,re.M)
    assert inline_count and int(inline_count[1])>=18
    print(f"Inline fiscal receipt: {inline_count[1]} assertions; fenced POST201 and GET observations commit atomically; no HTTP")


    def lookup(_):
        return sql("""
          set role authenticated;
          set request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated"}';
          select public.consume_cnpj_lookup();
        """, "tenant_test_client").strip()
    with ThreadPoolExecutor(max_workers=8) as pool:
        decisions = list(pool.map(lookup, range(16)))
    assert decisions.count("t") == 10 and decisions.count("f") == 6, "Concurrent requests bypassed quota"
    print("Lookup quota concurrency: 16 requests, 10 accepted, 6 denied")

    def concurrent_profile(_):
        result = docker("exec", "-i", CONTAINER, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres", source="""
          set role authenticated;
          set request.jwt.claims='{"sub":"00000000-0000-4000-8000-000000000003"}';
          select public.save_account_profile('Synthetic competing profile','',0)->>'version';
        """, check=False)
        if result.returncode:
            assert 'Profile changed' in result.stderr, "Unexpected account-profile concurrency error"
            return "stale"
        return result.stdout.strip()
    with ThreadPoolExecutor(max_workers=8) as pool:
        profiles = list(pool.map(concurrent_profile, range(8)))
    assert profiles.count('1') == 1 and profiles.count('stale') == 7, "Concurrent account profiles lost an edit"
    print("Account profile concurrency: 8 competing saves, 1 version, 7 stale edits rejected")

    def billing_claim(_):
        result = docker("exec", "-i", CONTAINER, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres", source="""
          set role service_role;
          select public.claim_billing_account('00000000-0000-4000-8000-000000000002',false);
        """, check=False)
        if result.returncode:
            assert 'Billing busy' in result.stderr, "Unexpected concurrent billing lease failure"
            return None
        return json.loads(result.stdout.strip())
    with ThreadPoolExecutor(max_workers=8) as pool:
        billing_claims = list(pool.map(billing_claim, range(8)))
    granted = [item for item in billing_claims if item]
    assert len(granted) == 1, "More than one billing action got the account lease"
    billing = granted[0]
    sql(f"set role service_role; select public.release_billing_account('{billing['tenant_id']}',false,'{billing['token']}');")

    def event_claim(_):
        result = docker("exec", "-i", CONTAINER, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "postgres", source="""
          set role service_role;
          select public.claim_stripe_event('evt_concurrent','invoice.paid','cus_synthetic',false,repeat('d',64));
        """, check=False)
        if result.returncode:
            assert 'Billing busy' in result.stderr, "Unexpected concurrent event claim failure"
            return None
        return json.loads(result.stdout.strip())
    with ThreadPoolExecutor(max_workers=8) as pool:
        event_claims = list(pool.map(event_claim, range(8)))
    granted_events = [item for item in event_claims if item]
    assert len(granted_events) == 1, "Concurrent webhooks obtained overlapping leases"
    event_token = granted_events[0]['token']
    def finish_event(_):
        return sql(f"set role service_role; select public.apply_stripe_event('evt_concurrent',false,'{event_token}','[]','[]',null);").strip()
    with ThreadPoolExecutor(max_workers=8) as pool:
        event_results = list(pool.map(finish_event, range(8)))
    assert event_results.count('t') == 1 and event_results.count('f') == 7, "Webhook committed twice"
    assert sql("select count(*) from private.stripe_events where id='evt_concurrent' and completed_at is not null;").strip() == '1'
    assert sql("select commission_cents from private.referral_commissions where referred_tenant=(select id from public.tenants where owner_user_id='00000000-0000-4000-8000-000000000002') and not livemode;").strip() == '400'
    print("Billing concurrency: 8 actions -> 1 account lease; 8 webhook claims -> 1 lease; 8 completions -> 1 commit; commission unchanged")

    # Fresh synthetic certificate metadata; no Vault bytes, credentials or official request.
    automatic_certificate = str(uuid.uuid4())
    automatic_company = sql("select c.id from public.companies c join public.tenants t on t.id=c.tenant_id where t.owner_user_id='00000000-0000-4000-8000-000000000001' order by c.id limit 1;").strip()
    automatic_tenant = sql(f"select tenant_id from public.companies where id='{automatic_company}';").strip()
    sql(f"""update public.company_certificates set status='replaced' where company_id='{automatic_company}' and status='active';
      insert into public.company_certificates(id,tenant_id,company_id,subject_cnpj,fingerprint,serial_number,valid_from,valid_until,created_by)
        select '{automatic_certificate}',tenant_id,id,cnpj,repeat('f',64),'SYNTHETIC AUTOMATIC RACE',now()-interval '1 day',now()+interval '1 day','00000000-0000-4000-8000-000000000001'
        from public.companies where id='{automatic_company}';
      set role service_role;
      select public.enqueue_certificate_verification('00000000-0000-4000-8000-000000000001','{automatic_certificate}');""")
    def automatic_claim(_):
        claimed = sql(f"set role service_role; select public.claim_certificate_verification('{automatic_tenant}');").strip()
        return json.loads(claimed) if claimed else None
    with ThreadPoolExecutor(max_workers=8) as pool:
        automatic_claims = [v for v in pool.map(automatic_claim, range(8)) if v]
    assert len(automatic_claims) == 1, "Automatic certificate check obtained overlapping leases"
    automatic_token = automatic_claims[0]['token']
    def automatic_finish(_):
        return sql(f"set role service_role; select public.finish_certificate_verification('{automatic_certificate}','{automatic_token}','sefin_verified',404);").strip()
    with ThreadPoolExecutor(max_workers=8) as pool:
        automatic_finishes = list(pool.map(automatic_finish, range(8)))
    assert automatic_finishes.count('t') == 1 and automatic_finishes.count('f') == 7, "Automatic certificate completion committed twice"
    print("Automatic A1 concurrency: 8 workers -> 1 lease; 8 completions -> 1 committed result (no live certificate/API)")

    # Synthetic email concurrency only: no external provider or real XML is contacted.
    email_owner = json.loads(sql("""select jsonb_build_object('batch',o.batch_id,'tenant',o.tenant_id,'actor',t.owner_user_id)::text
      from public.fiscal_documents d join public.fiscal_operations o on o.id=d.operation_id join public.tenants t on t.id=o.tenant_id
      where o.status='authorized' order by d.created_at limit 1;""").strip())
    sql(f"set role service_role;select public.enable_invoice_email('{email_owner['actor']}','{email_owner['batch']}');")
    def email_claim(_):
        value = sql(f"set role service_role;select public.claim_invoice_email('{email_owner['tenant']}');").strip()
        return json.loads(value) if value else None
    with ThreadPoolExecutor(max_workers=8) as pool:
        email_claims = [v for v in pool.map(email_claim, range(8)) if v]
    assert len(email_claims) == 1, "Email obtained overlapping leases"
    email_claimed = email_claims[0]
    def email_begin(_):
        value = sql(f"set role service_role;select public.begin_invoice_email('{email_claimed['id']}','{email_claimed['token']}',array['brevo','sendpulse','mailjet'],'test@example.com','nfse@example.com',true,repeat('a',64));").strip()
        return json.loads(value) if value else None
    with ThreadPoolExecutor(max_workers=8) as pool:
        email_intents = [v for v in pool.map(email_begin, range(8)) if v and v.get('provider')]
    assert len(email_intents) == 1, "Email obtained more than one external dispatch intent"
    assert sql("select count(*) from private.invoice_email_attempts;").strip() == '1', "Duplicate begin consumed quota"
    def email_finish(_):
        return sql(f"set role service_role;select public.finish_invoice_email('{email_claimed['id']}','{email_claimed['token']}','accepted','synthetic-provider-id');").strip()
    with ThreadPoolExecutor(max_workers=8) as pool:
        email_finishes = list(pool.map(email_finish, range(8)))
    assert email_finishes.count('t') == 1 and email_finishes.count('f') == 7, "Email acknowledgement committed twice"
    print("Email concurrency: 8 workers -> 1 lease; 8 starts -> 1 dispatch/quota slot; 8 completions -> 1 acknowledgement (no provider contacted)")

    provider_request = str(uuid.uuid4())
    def request_provider_tests(_):
        return sql(f"set role service_role;select public.request_email_provider_tests('00000000-0000-4000-8000-000000000001','{provider_request}','owner@example.com');").strip()
    with ThreadPoolExecutor(max_workers=8) as pool:
        provider_requests = list(pool.map(request_provider_tests, range(8)))
    assert provider_requests.count('t') == 8
    assert sql("select count(*) from private.email_provider_tests;").strip() == '3', "Concurrent requests created duplicate tests"
    provider_claim = json.loads(sql(f"set role service_role;select public.claim_email_provider_test('{automatic_tenant}');").strip())
    sql("update private.invoice_email_providers set next_allowed_at=now(),busy_until=now(),paused_until=now();")
    def begin_provider_test(_):
        value = sql(f"set role service_role;select public.begin_email_provider_test('{provider_claim['id']}','{provider_claim['token']}','notes@example.com',repeat('a',64));").strip()
        return json.loads(value) if value else None
    with ThreadPoolExecutor(max_workers=8) as pool:
        provider_intents = [v for v in pool.map(begin_provider_test, range(8)) if v and v.get('provider')]
    assert len(provider_intents) == 1, "Provider test obtained duplicate dispatch intents"
    assert sql("select count(*) from private.invoice_email_attempts where provider_test_id is not null;").strip() == '1'
    def finish_provider_test(_):
        return sql(f"set role service_role;select public.finish_email_provider_test('{provider_claim['id']}','{provider_claim['token']}','accepted','synthetic-provider-id');").strip()
    with ThreadPoolExecutor(max_workers=8) as pool:
        provider_finishes = list(pool.map(finish_provider_test, range(8)))
    assert provider_finishes.count('t') == 1 and provider_finishes.count('f') == 7
    print("Provider test concurrency: 8 requests -> 3 jobs; 8 starts -> 1 shared quota/dispatch; 8 finishes -> 1 commit (no email sent)")

    # Production concurrency uses only synthetic SQL state and never contacts SEFIN or email providers.
    sql((ROOT / 'tests/database/production-fixture.sql').read_text())
    # Each psql call has its own session: query persisted fixture identities instead of reusing GUCs.
    production_context = json.loads(sql("""
      select jsonb_build_object('actor',t.owner_user_id,'tenant',c.tenant_id,'company',c.id,'review',r.id,'hash',r.snapshot_sha256,
      'certificate',(select id from public.company_certificates where company_id=c.id and status='active' limit 1))
      from public.report_reviews r join public.companies c on c.id=r.company_id join public.tenants t on t.id=c.tenant_id
      where r.snapshot->>'environment'='production' order by r.created_at desc limit 1;
    """).strip())
    pc = production_context
    production_request = str(uuid.uuid4())
    def production_enqueue(_):
        return json.loads(sql(f"set role service_role; select public.enqueue_report_fiscal_production('{pc['actor']}','{pc['review']}','{pc['hash']}','{production_request}',true);").strip())['id']
    with ThreadPoolExecutor(max_workers=8) as pool:
        production_batches = list(pool.map(production_enqueue, range(8)))
    assert len(set(production_batches)) == 1, 'Concurrent production clicks duplicated the batch'
    production_batch = production_batches[0]
    production_operation = sql(f"select id from public.fiscal_operations where batch_id='{production_batch}' order by id limit 1;").strip()
    sql(f"update public.fiscal_operations set next_run_at=now()+interval '1 day' where batch_id='{production_batch}' and id<>'{production_operation}';")
    def production_claim(_):
        data = sql(f"set role service_role; select j from public.claim_fiscal_jobs_for_environment('production','{pc['tenant']}',1,false) j;").strip()
        return json.loads(data) if data else None
    with ThreadPoolExecutor(max_workers=8) as pool:
        production_claims = [v for v in pool.map(production_claim, range(8)) if v]
    assert len(production_claims) == 1, 'Concurrent production workers shared an active lease'
    production_token = production_claims[0]['lease_token']
    sql(f"set role service_role;select public.record_fiscal_environment_transport('{production_operation}','{production_token}','{pc['certificate']}',404);")
    def production_reserve(_):
        return json.loads(sql(f"set role service_role;select public.reserve_fiscal_identity('{production_operation}','{production_token}','{pc['certificate']}');").strip())
    with ThreadPoolExecutor(max_workers=8) as pool:
        production_identities = list(pool.map(production_reserve, range(8)))
    assert len({v['id'] for v in production_identities}) == 1
    assert sql("select next_number from private.dps_counters where environment='production';").strip() == '2', 'Concurrent reservation consumed multiple real numbers'
    production_dps = production_identities[0]['id']
    def production_begin(_):
        return sql(f"set role service_role;select public.begin_fiscal_send_traced('{production_operation}','{production_token}','{pc['certificate']}','SYNTHETIC ONLY {production_dps}','BEGIN CERTIFICATE synthetic only');").strip()
    with ThreadPoolExecutor(max_workers=8) as pool:
        production_intents = list(pool.map(production_begin, range(8)))
    assert production_intents.count('t') == 1 and production_intents.count('f') == 7, 'Concurrent production dispatch started twice'
    sql(f"update private.fiscal_execution set lease_until=now()-interval '1 second' where operation_id='{production_operation}';")
    recovery = production_claim(0)
    assert recovery['mode'] == 'reconcile', 'Expired production intent became a new preparation'
    assert sql(f"select transmit_count from public.fiscal_operations where id='{production_operation}';").strip() == '1'
    assert sql(f"set role service_role;select public.begin_fiscal_send_traced('{production_operation}','{recovery['lease_token']}','{pc['certificate']}','SYNTHETIC ONLY {production_dps}','BEGIN CERTIFICATE synthetic only');").strip() == 'f'
    print('Production concurrency: 8 confirmations -> 1 batch; 8 workers -> 1 lease; 8 reservations -> 1 number; 8 starts -> 1 intent; interrupted send -> GET-only reconciliation (no HTTP)')
    # New individual confirmations share the same company lock and immutable source scope.
    # The service queue has no direct SELECT grant on profiles; keep the lookup in this test-only trusted wrapper.
    sql(f"""create function public.test_individual_concurrency() returns jsonb language plpgsql security definer as $$
      declare p public.company_fiscal_profiles;begin
      select * into p from public.company_fiscal_profiles where company_id='{pc['company']}' order by version desc limit 1;
      return public.issue_standalone_for_environment('{pc['actor']}','{pc['company']}',p.id,p.configuration_sha256,gen_random_uuid(),
      '{{"amount":"14.29","competenceDate":"2026-11-29","commissionType":"Synthetic concurrent individual","reference":"concurrent-individual-27","recipient":{{"kind":"cnpj","document":"11222333000181","country":"BR","legalName":"Synthetic recipient"}}}}',
      p.configuration,false,0,'production',true,false);end $$;""")
    def individual_enqueue(_):
        return json.loads(sql("set role service_role;select public.test_individual_concurrency();").strip())['id']
    with ThreadPoolExecutor(max_workers=8) as pool:
        individual_batches = list(pool.map(individual_enqueue, range(8)))
    assert len(set(individual_batches)) == 1, 'Concurrent individual requests duplicated an operation'
    individual_batch = individual_batches[0]
    assert sql(f"select count(*) from public.fiscal_operations where batch_id='{individual_batch}';").strip() == '1'
    assert sql(f"select count(*) from private.production_standalone_approvals where batch_id='{individual_batch}';").strip() == '1'
    sql(f"update public.fiscal_operations set next_run_at=now()+interval '1 day' where batch_id='{individual_batch}';")
    sql('drop function public.test_individual_concurrency();')
    print('Individual production concurrency: 8 distinct requests for one payment -> 1 operation and 1 consent record (no HTTP)')

    cron_setup = (ROOT / "supabase/cron/invoice-email-worker.sql").read_text().replace("\nbegin;", "", 1).replace("\ncommit;", "", 1)
    cron_output = sql("begin;\n" + (ROOT / "tests/database/invoice-email-cron.sql").read_text() + "\n" + cron_setup + "\n" + (ROOT / "tests/database/invoice-email-cron-checks.sql").read_text() + "\nrollback;")
    cron_assertions = re.search(r"^EMAIL_CRON_ASSERTIONS=(\d+)$", cron_output, re.M)
    assert cron_assertions and int(cron_assertions[1]) == 7, "Email scheduler interface assertions did not complete"
    print("Email cron: 7 assertions passed (Cron/HTTP/Vault adapters synthetic; no remote request)")

    sql("""
      do $$ begin
        begin
          delete from auth.users where id='00000000-0000-4000-8000-000000000001';
          raise exception 'Owner deletion silently removed fiscal ownership';
        exception when foreign_key_violation then null; end;
      end $$;
    """)
    print("Retention: owner deletion blocked by foreign key")

    # Restore the synthetic database into a new database in the networkless container.
    backup = "/tmp/rex-recovery-fixture.dump"
    docker("exec", CONTAINER, "pg_dump", "-U", "postgres", "-Fc", "-f", backup, "postgres")
    docker("exec", CONTAINER, "createdb", "-U", "postgres", "rex_recovery")
    docker("exec", CONTAINER, "pg_restore", "-U", "postgres", "--exit-on-error", "-d", "rex_recovery", backup)

    def restored_sql(source):
        return docker("exec", "-i", CONTAINER, "psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1",
                      "-U", "postgres", "-d", "rex_recovery", source=source).stdout.strip()

    integrity = f"""
      select (select count(*) from auth.users),
        (select count(*) from private.report_sources),
        (select count(*) from private.fiscal_document_contents),
        (select count(*) from private.invoice_email_attempts),
        (select count(*) from private.fiscal_source_reservations),
        (select min(next_number) from private.dps_counters where environment='production'),
        (select status||':'||transmit_count from public.fiscal_operations where id='{production_operation}');
    """
    before = sql(integrity).strip()
    assert restored_sql(integrity) == before and before.endswith("|reconciling:1"), "Restore lost fiscal recovery state"
    assert restored_sql(f"""
      select (select count(d.id)>0 and bool_and(d.xml_sha256=encode(sha256(convert_to(x.xml,'UTF8')),'hex'))
        from public.fiscal_documents d join private.fiscal_document_contents x on x.document_id=d.id)
        and (select dps_sha256=encode(sha256(convert_to(signed_dps_xml,'UTF8')),'hex') from private.fiscal_execution where operation_id='{production_operation}')
        and not has_column_privilege('authenticated','public.certificate_verifications','lease_token','select')
        and not has_function_privilege('authenticated','public.certificate_material(uuid,uuid,text)','execute');
    """) == "t", "Restore lost document integrity or certificate access restrictions"
    assert restored_sql(f"""
      set role authenticated;
      set request.jwt.claims='{{"sub":"00000000-0000-4000-8000-000000000002"}}';
      select count(*) from public.fiscal_operations where id='{production_operation}';
    """) == "0", "RLS failed after restore"
    assert restored_sql(f"""
      update private.fiscal_execution set lease_until=now()-interval '1 second' where operation_id='{production_operation}';
      set role service_role;
      select j->>'mode' from public.claim_fiscal_jobs_for_environment('production','{pc['tenant']}',1,true) j;
    """) == "reconcile", "Restore made an interrupted transmission eligible to send again"
    print("Recovery drill: pg_dump and pg_restore preserved report sources, document hashes, RLS, numbering and GET-only recovery (synthetic data, no Vault)")
    sql((ROOT / "supabase/migrations/202612030030_paid_issuance_owner_access.sql").read_text())
    paid_access = sql((ROOT / "tests/database/paid-issuance.sql").read_text())
    assert "PAID_ACCESS_OK" in paid_access
    print("Paid access: owner only, verified identities, paid subscription, no credit/trial/test bypass, expiry and DB transmission guards passed")
    paid_probe = json.loads(sql("""
      update auth.users set email='whashingtonexpedito@gmail.com',email_confirmed_at=now(),banned_until=null
        where id='00000000-0000-4000-8000-000000000001';
      insert into private.rex_admin(user_id,email) values('00000000-0000-4000-8000-000000000001','whashingtonexpedito@gmail.com');
      create table public.test_owner_usage_probe(operation_id uuid,environment text,created_at timestamptz default now());
      create trigger test_owner_usage_probe after insert on public.test_owner_usage_probe for each row execute function private.record_billable_authorization();
      select jsonb_build_object('operation',o.id,'tenant',o.tenant_id) from public.fiscal_operations o
        join public.tenants t on t.id=o.tenant_id where t.owner_user_id='00000000-0000-4000-8000-000000000001'
        and o.environment='production' and not exists(select 1 from private.billing_usage u where u.operation_id=o.id) limit 1;
    """).strip())
    sql(f"insert into private.note_credit_grants(id,actor_id,tenant_id,quantity,remaining,reason) values(gen_random_uuid(),'00000000-0000-4000-8000-000000000001','{paid_probe['tenant']}',100,100,'Owner concurrency synthetic');")
    def owner_usage_insert(_):
        return sql(f"insert into public.test_owner_usage_probe(operation_id,environment) values('{paid_probe['operation']}','production');")
    with ThreadPoolExecutor(max_workers=8) as pool:
        list(pool.map(owner_usage_insert,range(8)))
    assert sql(f"select count(*)=1 and bool_and(status='owner_exempt' and subscription_id is null and unit_subcents=0) from private.billing_usage where operation_id='{paid_probe['operation']}';").strip()=='t'
    assert sql("select remaining=100 from private.note_credit_grants where reason='Owner concurrency synthetic';").strip()=='t'
    print('Owner billing concurrency: 8 simultaneous authorizations -> 1 exemption, no subscription/overage charge and no credit consumed (synthetic trigger probe)')
    sql((ROOT / "supabase/migrations/202612030031_operational_alerts_batch_summary.sql").read_text())
    monitor_result=sql((ROOT / "tests/database/operational-alerts.sql").read_text())
    assert "MONITOR_OK" in monitor_result
    print('Operational monitor: detection, deduplication, fenced notifications, recovery, ownership and complete batch counts passed')
    sql("insert into private.operational_alerts(kind,total,state) values('fiscal_stalled',1,'open');")
    def monitor_claim(_):
        raw=sql("set role service_role;select public.claim_operational_alert();").strip()
        return json.loads(raw) if raw else None
    with ThreadPoolExecutor(max_workers=8) as pool:
        monitor_claims=[c for c in pool.map(monitor_claim,range(8)) if c]
    assert len(monitor_claims)==1
    job=monitor_claims[0]
    def monitor_ack(_):
        return sql(f"set role service_role;select public.finish_operational_alert('{job['kind']}','{job['token']}','accepted');").strip()
    with ThreadPoolExecutor(max_workers=8) as pool:
        assert list(pool.map(monitor_ack,range(8))).count('t')==1
    print('Monitor concurrency: 8 claims -> 1 notification reservation; 8 finishes -> 1 acknowledgement (no provider)')



finally:
    env.pop("POSTGRES_PASSWORD", None)
    if started:
        docker("rm", "--force", "--volumes", CONTAINER)
