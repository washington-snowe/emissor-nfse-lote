import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';import {tmpdir} from 'node:os';
const root=process.cwd(),require=createRequire(import.meta.url),{build}=require(path.join(root,'node_modules/esbuild'));
const dir=await mkdtemp(path.join(tmpdir(),'rex-monitor-'));const names=['NFSE_EMAIL_ENABLED','NFSE_EMAIL_FROM','BREVO_API_KEY','SENDPULSE_CLIENT_ID','SENDPULSE_CLIENT_SECRET','SITE_URL'];const saved=names.map(k=>process.env[k]);
const clock=Date.now;
function reset(extra={}){return globalThis.monitorHarness={rpc:[],sent:[],outcomes:['accepted'],candidate:null,session:null,stripe:[],elapsed:0,claimed:false,...extra};}
try{
 Object.assign(process.env,{NFSE_EMAIL_ENABLED:'true',NFSE_EMAIL_FROM:'notas@rexnotas.com.br',BREVO_API_KEY:'synthetic',SENDPULSE_CLIENT_ID:'synthetic',SENDPULSE_CLIENT_SECRET:'synthetic',SITE_URL:'https://rex.example'});
 Date.now=()=>clock()+globalThis.monitorHarness.elapsed;
 const virtual={
 'server-only':'',
 '@/lib/supabase/admin':`export function createAdminClient(){return {async rpc(name,args){const h=globalThis.monitorHarness;h.rpc.push({name,args});if(name==='operational_payment_check')return {data:h.candidate};if(name==='claim_operational_alert'){if(h.claimed)return {data:null};h.claimed=true;return {data:{kind:'fiscal_stalled',total:2,recipient:'whashingtonexpedito@gmail.com',token:'synthetic'}};}return {data:true};}}}`,
 '@/lib/billing/stripe-http':`export function stripeConfig(){return {live:true}};export async function stripeGet(url){const h=globalThis.monitorHarness;h.stripe.push(url);if(h.stripeError)throw Error('synthetic');return h.session}`,
 '@/lib/email/providers':`export async function sendInvoiceEmail(provider,message){const h=globalThis.monitorHarness;h.sent.push({provider,message});h.elapsed+=h.advance??0;return {outcome:h.outcomes.shift()??'failed'}}`,
 };
 reset();const compiled=await build({entryPoints:[path.join(root,'src/lib/operational-monitor.ts')],bundle:true,platform:'node',format:'esm',write:false,tsconfig:path.join(root,'tsconfig.json'),plugins:[{name:'monitor-boundaries',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(virtual,a.path)?{path:a.path,namespace:'test'}:undefined);b.onLoad({filter:/.*/,namespace:'test'},a=>({contents:virtual[a.path],loader:'js'}));}}]});
 const file=path.join(dir,'monitor.mjs');await writeFile(file,compiled.outputFiles[0].text);const {monitorOperations}=await import(file);
 let h=reset();await monitorOperations();assert.equal(h.sent.length,1);assert.equal(h.sent[0].message.to,'whashingtonexpedito@gmail.com');assert.ok(!('xml' in h.sent[0].message));assert.equal(h.rpc.at(-1).args.p_outcome,'accepted');
 h=reset({outcomes:['network_uncertain','accepted']});await monitorOperations();assert.equal(h.sent.length,1,'uncertain SMTP is never repeated on a fallback');assert.equal(h.rpc.at(-1).args.p_outcome,'uncertain');
 h=reset({outcomes:['failed','accepted']});await monitorOperations();assert.equal(h.sent.length,2);assert.equal(h.rpc.at(-1).args.p_outcome,'accepted');
 h=reset({outcomes:['failed','accepted'],advance:30000});await monitorOperations();assert.equal(h.sent.length,1,'fallback respects time budget');
 const candidate={tenant:'synthetic-tenant',session:'cs_synthetic',customer:'cus_synthetic'};
 h=reset({candidate,session:{id:candidate.session,customer:candidate.customer,livemode:true,status:'complete',payment_status:'paid',amount_total:1490}});await monitorOperations();assert.equal(h.stripe[0],'/checkout/sessions/cs_synthetic');assert.equal(h.rpc.find(c=>c.name==='finish_operational_payment_check').args.p_paid,true);assert.ok(h.rpc.every(c=>!c.name.startsWith('apply_stripe')&&!c.name.startsWith('enqueue')));
 h=reset({candidate,session:{id:candidate.session,customer:'cus_other',livemode:true,status:'complete',payment_status:'paid',amount_total:1490}});await monitorOperations();assert.ok(!h.rpc.some(c=>c.name==='finish_operational_payment_check'),'foreign Stripe identity ignored');
 h=reset({candidate,stripeError:true});await monitorOperations();assert.ok(!h.rpc.some(c=>c.name==='finish_operational_payment_check'),'failed reads preserve previous evidence');
 process.env.NFSE_EMAIL_ENABLED='false';h=reset();await monitorOperations();assert.ok(h.rpc.some(c=>c.name==='scan_operational_alerts'));assert.equal(h.sent.length,0);
 console.log('Monitor: owner-only text alerts, no documents, fenced outcomes, fallback/budget, Stripe identity and GET-only checks passed. No external effects.');
}finally{Date.now=clock;delete globalThis.monitorHarness;names.forEach((k,i)=>saved[i]===undefined?delete process.env[k]:process.env[k]=saved[i]);await rm(dir,{recursive:true,force:true});}
