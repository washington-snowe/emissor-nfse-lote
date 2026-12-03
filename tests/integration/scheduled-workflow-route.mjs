// HTTP handler contract with synthetic Next/worker boundaries; no actual jobs.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url),root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const {build}=require(path.join(process.env.UI_TOOLS_DIR??path.join(root,'node_modules'),'esbuild'));
const temporary=await mkdtemp(path.join(tmpdir(),'rex-relay-route-')),previous=process.env.EMAIL_WORKER_SECRET;
try{
 globalThis.relayRouteHarness={afters:[],loads:0,calls:[]};
 process.env.EMAIL_WORKER_SECRET='synthetic-relay-secret-'.repeat(2);
 const virtual={
  '@/lib/operational-monitor':`export async function monitorOperations(){globalThis.relayRouteHarness.monitored=(globalThis.relayRouteHarness.monitored??0)+1;}`,
  'next/server':`export const NextResponse=class extends Response{static json(value,options){return new Response(JSON.stringify(value),{...options,headers:{...options?.headers,'Content-Type':'application/json'}});}};export function after(fn){globalThis.relayRouteHarness.afters.push(fn);}`,
  '@/lib/queue-runner':`globalThis.relayRouteHarness.loads++;export async function processQueuedWork(...args){globalThis.relayRouteHarness.calls.push(args);return {processed:2,available:true};}`,
 };
 const result=await build({entryPoints:[path.join(root,'src/app/api/jobs/email/route.ts')],bundle:true,platform:'node',format:'esm',write:false,tsconfig:path.join(root,'tsconfig.json'),plugins:[{name:'relay-boundaries',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(virtual,a.path)?{path:a.path,namespace:'boundary'}:undefined);b.onLoad({filter:/.*/,namespace:'boundary'},a=>({contents:virtual[a.path],loader:'js'}));}}]});
 const modulePath=path.join(temporary,'route.mjs');await writeFile(modulePath,result.outputFiles[0].text);const route=await import(modulePath),h=globalThis.relayRouteHarness;
 assert.equal(h.loads,0,'importing the relay handler must not load the worker graph');
 const request=(body,token=process.env.EMAIL_WORKER_SECRET)=>new Request('https://relay.example.com/api/jobs',{method:'POST',headers:{authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await route.POST(request({remaining:500},'wrong'))).status,401);assert.equal(h.loads,0);
 const response=await route.POST(request({}));assert.equal(response.status,202);assert.equal(h.loads,0);assert.equal(h.calls.length,0);
 await h.afters[0]();assert.equal(h.loads,1);assert.deepEqual(h.calls,[[]],"scheduler wakes the complete durable workflow, not only email deliveries");
 const monitorRequest=request({});monitorRequest.headers.set('x-rexnotas-monitor','1');
 assert.equal((await route.POST(monitorRequest)).status,202);assert.equal(h.monitored??0,0);await h.afters[1]();assert.equal(h.monitored,1);assert.equal(h.calls.length,1,'monitor does not run fiscal jobs');
 const invalid=request({},'wrong');invalid.headers.set('x-rexnotas-monitor','1');assert.equal((await route.POST(invalid)).status,401);assert.equal(h.afters.length,2);
 console.log('Scheduled workflow: rejects wrong secret, acknowledges before loading, wakes fiscal and email recovery through the unified runner. No external effects.');
}finally{delete globalThis.relayRouteHarness;if(previous===undefined)delete process.env.EMAIL_WORKER_SECRET;else process.env.EMAIL_WORKER_SECRET=previous;await rm(temporary,{recursive:true,force:true});}
