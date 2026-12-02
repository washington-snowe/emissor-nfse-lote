import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),require=createRequire(import.meta.url);
const {build}=require('esbuild'),{chromium}=require('playwright-core');
const output=await mkdtemp(path.join(tmpdir(),'rex-spinner-ui-'));let server,browser;
try{
 await build({entryPoints:[path.join(root,'tests/ui/button-progress-entry.tsx')],bundle:true,jsx:'automatic',outfile:path.join(output,'bundle.js'),tsconfig:path.join(root,'tsconfig.json')});
 server=createServer(async(req,res)=>{
  const files={'/bundle.js':[path.join(output,'bundle.js'),'text/javascript'],'/globals.css':[path.join(root,'src/app/globals.css'),'text/css'],'/experience.css':[path.join(root,'src/app/experience.css'),'text/css'],'/panel.css':[path.join(root,'src/app/painel/panel.css'),'text/css']};
  if(files[req.url]){const [file,type]=files[req.url];res.setHeader('Content-Type',type);res.end(await readFile(file));return;}
  res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<html lang="pt-BR"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/globals.css"><link rel="stylesheet" href="/experience.css"><link rel="stylesheet" href="/panel.css"><div id="root"></div><script src="/bundle.js"></script></html>');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin=`http://127.0.0.1:${server.address().port}`;
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH??'/usr/bin/chromium',headless:true});
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const shape=el=>{const s=getComputedStyle(el),b=el.getBoundingClientRect();return {width:b.width,height:b.height,radius:s.borderRadius,clip:s.clipPath,background:s.backgroundColor};};
 for(const reducedMotion of ['no-preference','reduce'])for(const width of [1440,390,320]){
  await page.emulateMedia({reducedMotion});await page.setViewportSize({width,height:844});await page.goto(origin);
  for(const id of ['primary','secondary','login']){
   const button=page.locator('#'+id);await page.mouse.move(0,0);await page.waitForTimeout(240);const before=await button.evaluate(shape);
   await button.click();await page.mouse.move(0,0);await page.waitForTimeout(260);const during=await button.evaluate(shape);
   assert.ok(Math.abs(before.width-during.width)<1&&Math.abs(before.height-during.height)<1,'loading preserves button dimensions');
   assert.equal(before.radius,during.radius);assert.equal(during.clip,'none','button never morphs or clips into a circle');
   assert.equal(await button.locator('.action-label-idle').evaluate(el=>getComputedStyle(el).opacity),'0');
   assert.equal(await button.locator('.action-label-progress').evaluate(el=>getComputedStyle(el).opacity),'1');
   assert.equal(await button.locator('.action-label-idle').evaluate(el=>getComputedStyle(el).filter),'none');
   assert.equal(await button.getAttribute('aria-busy'),'true');assert.ok(await button.isDisabled());
   assert.notEqual(await button.locator('.sr-only').textContent(),'');
   const spinner=await button.locator('.action-spinner').evaluate(el=>getComputedStyle(el).animationName);
   assert.equal(spinner,reducedMotion==='reduce'?'none':'action-spin');
   await page.locator('#reset').click();await page.waitForTimeout(220);assert.equal(await button.locator('.action-label-idle').evaluate(el=>getComputedStyle(el).opacity),'1');
  }
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }
 assert.deepEqual(errors,[]);console.log('Button progress: text/spinner crossfade only; stable rectangle, radius and hit area; no blur or morph; accessible busy status and reduced motion; desktop/390/320px.');
}finally{await browser?.close();if(server?.listening)await new Promise(resolve=>server.close(resolve));await rm(output,{recursive:true,force:true});}
