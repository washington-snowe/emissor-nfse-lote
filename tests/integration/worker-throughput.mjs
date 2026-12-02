// Scheduling/load test only. Auth, DB, execution and relay boundaries are synthetic.
// Fiscal signatures, POST fencing and recovery are separately exercised by the
// real execution integration and PostgreSQL concurrency suites. No external I/O.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(import.meta.url);
const {build}=require(path.join(process.env.UI_TOOLS_DIR??path.join(root,'node_modules'),'esbuild'));
const temporary=await mkdtemp(path.join(tmpdir(),'rex-worker-throughput-'));
const contract=JSON.parse(await readFile(path.join(root,'integrations/nfse/contracts/sefin-homologation-v1.structural.json'),'utf8'));
const originalNow=Date.now,originalFetch=globalThis.fetch;
const envNames=['NFSE_HOMOLOGATION_ENABLED','NFSE_PRODUCTION_ENABLED','SITE_URL','CRON_SECRET'];
const env=envNames.map(name=>process.env[name]);
function reset(count=8){
 const h={jobs:Array.from({length:count},(_,i)=>({id:'synthetic-'+i,environment:'homologation'})),calls:[],claims:[],started:new Set(),finished:[],active:0,peak:0,elapsed:0,advance:0,fail:false,stages:[],relay:[],queuedFiscal:2,relayStatus:202,certificates:0};
 h.admin={async rpc(name,args){h.calls.push(name);
  if(name==='fiscal_contract')return {data:contract};
  if(name==='fiscal_production_schema_ready'||name==='fiscal_local_danfse_ready')return {data:false};
  if(name.endsWith('_ready'))return {data:true};
  if(name==='claim_fiscal_jobs'){h.claims.push(args);return {data:h.jobs.splice(0,args.p_limit)};}
  throw new Error('Unexpected RPC: '+name);
 }};
 globalThis.workerHarness=h;Date.now=()=>originalNow()+h.elapsed;return h;
}
try{
 const virtual={
  'server-only':'',
  '@/lib/supabase/admin':'export function createAdminClient(){return globalThis.workerHarness.admin;}',
  '@/lib/certificate-material':'export async function loadCertificateMaterial(){throw new Error("Scheduling test cannot open a certificate");}',
  '@/lib/nfse/signature':'export function signDps(){throw new Error("Scheduling test cannot sign");}',
  '@/lib/nfse/schema':'export async function validateFiscalSchema(){throw new Error("Unexpected XSD call");}',
  '@/lib/nfse/receipt':'export async function verifyOfficialNfseContents(){throw new Error("Unexpected receipt");}',
  '@/lib/nfse/execute':`export async function executeFiscalJob(job){const h=globalThis.workerHarness;if(h.started.has(job.id))throw new Error('Duplicate lease');h.started.add(job.id);h.active++;h.peak=Math.max(h.peak,h.active);try{await new Promise(resolve=>setTimeout(resolve,25));h.elapsed+=h.advance;if(h.fail&&job.id==='synthetic-0')throw new Error('Synthetic worker failure');h.finished.push(job.id);}finally{h.active--;}}`,
  '@/lib/certificate-check-jobs':`export async function processCertificateChecks(){const h=globalThis.workerHarness;h.stages.push('certificate');return {processed:h.certificates,available:true,attempted:h.certificates>0};}`,
  '@/lib/report-jobs':`export async function processReportJobs(){globalThis.workerHarness.stages.push('report');return {processed:0,available:true};}`,
  '@/lib/billing/usage-jobs':`export async function processBillingUsage(){globalThis.workerHarness.stages.push('billing');return {processed:0,available:true};}`,
  '@/lib/fiscal-jobs':`export async function processFiscalJobs(tenant,deadline,options){const h=globalThis.workerHarness;h.stages.push('fiscal');h.fiscalOptions=options;h.elapsed+=h.advance;return {processed:Math.min(h.queuedFiscal,options.maxJobs),available:true};}`,
  '@/lib/email/jobs':`export async function processInvoiceEmails(){globalThis.workerHarness.stages.push('email');return {processed:0,available:true};}`,
 };
 const built=await build({stdin:{contents:'export {processFiscalJobs} from "./src/lib/fiscal-jobs.ts";export {processQueuedWork} from "./src/lib/queue-runner.ts";',resolveDir:root},bundle:true,platform:'node',format:'esm',write:false,tsconfig:path.join(root,'tsconfig.json'),plugins:[{name:'synthetic-worker-boundaries',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(virtual,a.path)?{path:a.path,namespace:'boundary'}:undefined);b.onLoad({filter:/.*/,namespace:'boundary'},a=>({contents:virtual[a.path],loader:'js'}));}}]});
 const modulePath=path.join(temporary,'workers.mjs');await writeFile(modulePath,built.outputFiles[0].text);const {processFiscalJobs,processQueuedWork}=await import(modulePath);
 process.env.NFSE_HOMOLOGATION_ENABLED='true';delete process.env.NFSE_PRODUCTION_ENABLED;
 let h=reset();let started=performance.now();for(let i=0;i<8;i++)assert.equal((await processFiscalJobs('synthetic-tenant')).processed,1);const serialMs=performance.now()-started;
 assert.equal(h.peak,1);assert.equal(h.calls.filter(name=>name==='fiscal_contract').length,8);
 h=reset();started=performance.now();assert.equal((await processFiscalJobs('synthetic-tenant',Date.now()+45000,{concurrency:2,maxJobs:8})).processed,8);const batchedMs=performance.now()-started;
 assert.equal(h.peak,2);assert.equal(h.started.size,8);assert.equal(h.finished.length,8);assert.equal(h.active,0);
 for(const name of ['fiscal_contract','fiscal_diagnostics_ready','fiscal_schema_diagnostics_ready','fiscal_production_schema_ready'])assert.equal(h.calls.filter(call=>call===name).length,1,'capabilities are invocation-local, not repeated per note');
 assert.ok(h.claims.every(args=>args.p_limit===2&&args.p_tenant==='synthetic-tenant'));
 h=reset();assert.equal((await processFiscalJobs('synthetic-tenant',Date.now()+45000,{concurrency:99,maxJobs:3})).processed,3);assert.deepEqual(h.claims.map(args=>args.p_limit),[2,1]);
 h=reset();h.advance=6000;assert.equal((await processFiscalJobs('synthetic-tenant',Date.now()+45000,{concurrency:2,maxJobs:8})).processed,2);assert.equal(h.claims.length,1);assert.equal(h.jobs.length,6,'remaining notes were never leased without a full send budget');
 h=reset();assert.equal((await processFiscalJobs('synthetic-tenant',Date.now()+30000,{concurrency:2,maxJobs:8})).processed,0);assert.equal(h.claims.length,0);
 h=reset();h.fail=true;await assert.rejects(processFiscalJobs('synthetic-tenant',Date.now()+45000,{concurrency:2,maxJobs:8}),/unavailable/);assert.equal(h.active,0);assert.equal(h.finished.length,1);assert.equal(h.claims.length,1,'a failed wave never leaves another unawaited lane');
 process.env.SITE_URL='https://relay.example.com';process.env.CRON_SECRET='synthetic-worker-secret-'.repeat(2);
 globalThis.fetch=async(url,options)=>{const h=globalThis.workerHarness;h.relay.push({url,options,body:JSON.parse(options.body)});return {ok:h.relayStatus===202,status:h.relayStatus};};
 h=reset();h.queuedFiscal=8;assert.equal((await processQueuedWork('synthetic-tenant',500)).continued,true);assert.deepEqual(h.fiscalOptions,{concurrency:2,maxJobs:8});assert.equal(h.relay[0].body.remaining,499);assert.equal(h.relay[0].options.redirect,'error');assert.equal(h.relay[0].options.cache,'no-store');assert.equal(h.calls.length,0,'continuation does not need four readiness queries');assert.ok(!h.stages.includes('email'));
 h=reset();h.advance=46000;assert.equal((await processQueuedWork('synthetic-tenant')).continued,true,'finishing beyond the work cutoff must still continue within the response budget');
 h=reset();h.queuedFiscal=0;assert.equal((await processQueuedWork()).continued,false);assert.equal(h.relay.length,0);assert.ok(h.stages.includes('email'),'a final empty invocation ends the chain');
 h=reset();assert.equal((await processQueuedWork('synthetic-tenant',1)).processed,1);assert.equal(h.relay.length,0,'remaining job cap is respected');
 h=reset();h.relayStatus=503;assert.equal((await processQueuedWork()).continued,false,'HTTP failure is not reported as accepted continuation');
 h=reset();h.certificates=1;await processQueuedWork();assert.deepEqual(h.stages,['certificate'],'certificate checks preserve priority and lazy-load no other task');
 console.log(JSON.stringify({suite:'worker-throughput',syntheticSerial8Ms:Math.round(serialMs),syntheticBatched8Ms:Math.round(batchedMs),maxConcurrent:2,capabilityReadsPerInvocation:1,noExternalEffects:true}));
}finally{Date.now=originalNow;globalThis.fetch=originalFetch;envNames.forEach((name,i)=>{if(env[i]===undefined)delete process.env[name];else process.env[name]=env[i];});delete globalThis.workerHarness;await rm(temporary,{recursive:true,force:true});}
