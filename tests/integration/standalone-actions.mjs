// Real action and domain validation with explicit Auth/DB/Next/worker boundaries.
// No network, certificate, real fiscal document or email is used.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ids = { actor: "00000000-0000-4000-8000-000000000001", tenant: "00000000-0000-4000-8000-000000000002", company: "00000000-0000-4000-8000-000000000003", profile: "00000000-0000-4000-8000-000000000004", request: "00000000-0000-4000-8000-000000000005" };
const configuration = { issuerMunicipality: "3550308", series: "1", simplesOption: "2", specialRegime: "0", serviceMunicipality: "3550308", nationalTaxCode: "170601", description: "Serviço sintético", issTaxation: "1", issWithholding: "1", totals: { mode: "not_informed" } };
const data = { amount: "12,34", competenceDate: "2026-11-29", reference: "synthetic-payment", commissionType: "Comissão sintética", recipient: { kind: "cnpj", document: "11222333000181", country: "BR", legalName: "Tomador sintético", email: "fixture@example.com" }, configuration };
function reset() {
  const h = { authenticated: true, company: true, profileHash: "a".repeat(64), ready: true, schema: true, validXml: true, calls: [], reads: [], afters: [], queued: [], rows: [] };
  h.client = { async rpc(name) { if(name==="rex_issuance_access")return {data:{allowed:h.issuanceAllowed!==false}}; assert.equal(name, "production_report_status"); return { data: { ready: h.ready, danfseSource: "local_nt008" } }; }, from(table) {
    const filters = [];
    return { select() { return this; }, eq(key, value) { filters.push([key, value]); return this; }, order() { return this; }, limit() { return this; }, async maybeSingle() {
      h.reads.push({ table, filters });
      assert.ok(filters.some(([key, value]) => key === "tenant_id" && value === ids.tenant));
      return { data: table === "companies" ? h.company ? { id: ids.company, cnpj: "11222333000181", tax_regime: "mei" } : null : { id: ids.profile, configuration_sha256: h.profileHash, valid_from: "2026-01-01" } };
    } };
  } };
  h.admin = { async rpc(name, args) {
    h.calls.push({ name, args });
    if (name === "fiscal_standalone_environment_ready") return { data: h.schema };
    assert.equal(args.p_actor, ids.actor);
    if (name === "reserve_company_operation") return { data: true };
    assert.equal(name, "issue_standalone_for_environment"); assert.equal(args.p_company, ids.company);
    assert.equal(args.p_confirmed, true); assert.equal(args.p_expected_profile_sha256, "a".repeat(64));
    h.queued.push(args); return { data: { id: "synthetic-batch", templateVersion: 1 } };
  } };
  globalThis.individualHarness = h; return h;
}
function request(overrides = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ request_id: ids.request, template_version: "0", environment: "production", reviewed: "on", payload: JSON.stringify(data), ...overrides })) form.set(key, value);
  return form;
}
const temporary = await mkdtemp(path.join(tmpdir(), "rex-individual-actions-"));
const previous = process.env.NFSE_PRODUCTION_ENABLED;
try {
  const result = await build({ entryPoints: ["src/app/painel/notas/actions.ts"], bundle: true, platform: "node", format: "esm", write: false, plugins: [{ name: "isolated-boundaries", setup(b) {
    const virtual = {
      "server-only": "", "next/cache": "export function revalidatePath(){}",
      "next/server": "export function after(fn){globalThis.individualHarness.afters.push(fn)}",
      "@/lib/tenancy-server": `export async function requireWorkspace(){const h=globalThis.individualHarness;if(!h.authenticated)throw new Error('AUTH_REQUIRED');return {client:h.client,context:{tenantId:'${ids.tenant}',user:{id:'${ids.actor}'}}}}`,
      "@/lib/supabase/admin": "export function createAdminClient(){return globalThis.individualHarness.admin}",
      "@/lib/queue-runner": "export async function processQueuedWork(){}",
      "@/lib/email/config": "export function emailConfig(){return {enabled:true}}",
      "@/lib/nfse/schema": "export async function validateFiscalSchema(xml,kind,revision){globalThis.individualHarness.rows.push({xml,kind,revision});return globalThis.individualHarness.validXml}",
    };
    b.onResolve({ filter: /.*/ }, args => Object.hasOwn(virtual, args.path) ? { path: args.path, namespace: "fixture" } : undefined);
    b.onLoad({ filter: /.*/, namespace: "fixture" }, args => ({ contents: virtual[args.path], loader: "js" }));
  } }] });
  const file = path.join(temporary, "actions.mjs"); await writeFile(file, result.outputFiles[0].text);
  const { issueStandalone } = await import(pathToFileURL(file));
  const issue = form => issueStandalone(ids.company, ids.profile, "a".repeat(64), form);
  process.env.NFSE_PRODUCTION_ENABLED = "true";
  for (const mutate of [h => { h.issuanceAllowed = false; }, h => { h.authenticated = false; }, h => { h.company = false; }, h => { h.profileHash = "b".repeat(64); }, h => { h.ready = false; }, h => { h.schema = false; }, h => { h.validXml = false; }]) {
    const h = reset(); mutate(h);
    try { assert.ok((await issue(request())).error); } catch (error) { assert.equal(error.message, "AUTH_REQUIRED"); }
    assert.equal(h.queued.length, 0); assert.equal(h.afters.length, 0);
  }
  for (const overrides of [{ reviewed: "" }, { environment: "homologation" }, { payload: JSON.stringify({ ...data, amount: "1,001" }) }, { send_email: "on", payload: JSON.stringify({ ...data, recipient: { ...data.recipient, email: "" } }) }]) {
    const h = reset(); assert.ok((await issue(request(overrides))).error); assert.equal(h.queued.length, 0);
  }
  let h = reset(); assert.equal((await issue(request({ send_email: "on" }))).id, "synthetic-batch");
  assert.equal(h.queued[0].p_environment, "production"); assert.equal(h.queued[0].p_email_confirmed, true);
  assert.equal(h.queued[0].p_data.amount, "12.34"); assert.equal(h.queued[0].p_request, ids.request);
  assert.equal(h.rows[0].revision, "production-20260209"); assert.match(h.rows[0].xml, /<tpAmb>1<\/tpAmb>/); assert.equal(h.afters.length, 1);
  process.env.NFSE_PRODUCTION_ENABLED = "false";
  h = reset(); assert.equal((await issue(request({ environment: "homologation" }))).id, "synthetic-batch");
  assert.equal(h.queued[0].p_environment, "homologation"); assert.equal(h.queued[0].p_email_confirmed, false);
  assert.equal(h.rows[0].revision, "homologation-20261020"); assert.match(h.rows[0].xml, /<tpAmb>2<\/tpAmb>/);
  console.log("Individual actions: Auth/tenant/profile/consent/environment/readiness/XSD guards, exact amounts and optional email passed; no external effects.");
} finally {
  if (previous === undefined) delete process.env.NFSE_PRODUCTION_ENABLED; else process.env.NFSE_PRODUCTION_ENABLED = previous;
  delete globalThis.individualHarness; await rm(temporary, { recursive: true, force: true });
}
