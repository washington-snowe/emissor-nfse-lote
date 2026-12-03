// Exercise the real proxy; Auth and Next response boundaries are synthetic.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
const root=process.cwd(),require=createRequire(import.meta.url),{build}=require(path.join(root,'node_modules/esbuild'));
const dir=await mkdtemp(path.join(tmpdir(),'rex-paid-proxy-'));
const old=[process.env.SUPABASE_URL,process.env.SUPABASE_PUBLISHABLE_KEY];
try{
 process.env.SUPABASE_URL='https://synthetic.supabase.co';process.env.SUPABASE_PUBLISHABLE_KEY='sb_publishable_synthetic';
 const virtual={
  'next/server':`class Jar{items=new Map();set(n,v,o){if(typeof n==='object'){this.items.set(n.name,n);return;}this.items.set(n,{name:n,value:v,...o});}getAll(){return [...this.items.values()];}}export class NextResponse extends Response{cookies=new Jar();static next(){return new NextResponse(null,{status:200});}static redirect(url){return new NextResponse(null,{status:307,headers:{location:String(url)}});}}`,
  '@supabase/ssr':`export function createServerClient(url,key,opts){return {auth:{async getSession(){if(globalThis.proxyHarness.refresh)opts.cookies.setAll([{name:'sb-synthetic-auth-token',value:'synthetic-refreshed',options:{httpOnly:true,secure:true}}]);return {data:{session:globalThis.proxyHarness.session?{}:null}};}},async rpc(name){globalThis.proxyHarness.calls.push(name);if(globalThis.proxyHarness.throw)throw Error('Synthetic access outage');return globalThis.proxyHarness.error?{error:{code:'synthetic'}}:{data:{allowed:globalThis.proxyHarness.allowed}};}}}`,
 };
 const compiled=await build({entryPoints:[path.join(root,'src/proxy.ts')],bundle:true,platform:'node',format:'esm',write:false,tsconfig:path.join(root,'tsconfig.json'),plugins:[{name:'proxy-boundaries',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(virtual,a.path)?{path:a.path,namespace:'test'}:undefined);b.onLoad({filter:/.*/,namespace:'test'},a=>({contents:virtual[a.path],loader:'js'}));}}]});
 const file=path.join(dir,'proxy.mjs');await writeFile(file,compiled.outputFiles[0].text);const {proxy}=await import(file);
 function reset(extra={}){return globalThis.proxyHarness={session:true,allowed:false,calls:[],...extra};}
 function request(route,method='GET'){const url=new URL('https://rex.example'+route);url.clone=()=>new URL(url);const items=new Map();return {nextUrl:url,method,cookies:{getAll:()=>[...items].map(([name,value])=>({name,value})),has:name=>items.has(name),set:(name,value)=>items.set(name,value)}};}
 for(const route of ['/painel','/painel/importacoes','/painel/notas/nova','/painel/empresas/nova','/painel/certificados']){
  reset();const r=await proxy(request(route));assert.equal(r.status,307);assert.equal(r.headers.get('location'),'https://rex.example/painel/conta/assinatura?acesso=plano');assert.equal(r.headers.get('Cache-Control'),'private, no-store');
 }
 for(const route of ['/painel/conta/assinatura','/painel/conta/perfil','/painel/conta/login','/painel/notas','/painel/notas/documentos/example','/painel/notas/lotes/example']){
  const h=reset();assert.equal((await proxy(request(route))).status,200);assert.equal(h.calls.length,0,'billing/profile/historical reading never loops through the paywall');
 }
 for(const extra of [{allowed:true},{session:false}]){reset(extra);assert.equal((await proxy(request('/painel'))).status,200);}
 for(const extra of [{error:true},{throw:true}]){reset(extra);assert.equal((await proxy(request('/painel'))).status,307,'access check failure grants nothing');}
 reset({refresh:true});const refreshed=await proxy(request('/painel'));assert.equal(refreshed.cookies.getAll().find(c=>c.name==='sb-synthetic-auth-token')?.value,'synthetic-refreshed');
 reset();assert.equal((await proxy(request('/painel','POST'))).status,200,'Actions enforce entitlement themselves and are not redirected with a POST body');
 console.log('Paid proxy: protected navigation, checkout exceptions, historical access, fail-closed RPC, refreshed cookies and POST handling passed. No external effects.');
}finally{delete globalThis.proxyHarness;for(const [i,key]of ['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY'].entries()){if(old[i]===undefined)delete process.env[key];else process.env[key]=old[i];}await rm(dir,{recursive:true,force:true});}
