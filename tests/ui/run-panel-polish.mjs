import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const tools = process.env.UI_TOOLS_DIR;
if (!tools) throw new Error("Set UI_TOOLS_DIR as described in docs/cadastro-empresas.md.");
const require = createRequire(import.meta.url);
const { build } = require(path.join(tools, "esbuild"));
const { chromium } = require(path.join(tools, "playwright-core"));
const output = await mkdtemp(path.join(tmpdir(), "nfse-report-ui-"));
let browser;
let server;
try {
  await mkdir(path.join(root, "shots/polish"), { recursive: true });
  await build({ entryPoints: [path.join(root, "tests/ui/panel-polish-entry.tsx")], bundle: true, jsx: "automatic", outfile: path.join(output, "bundle.js"), tsconfig: path.join(root, "tsconfig.json"), alias: {
    "@/app/auth/actions": path.join(root, "tests/ui/auth-actions.ts"),
    "@/app/painel/navigation-actions": path.join(root, "tests/ui/workflow-actions.ts"),
    "@/app/painel/conta/actions": path.join(root, "tests/ui/workflow-actions.ts"),
    "@/app/painel/conta/assinatura/actions": path.join(root, "tests/ui/workflow-actions.ts"),
    "@/app/painel/certificados/actions": path.join(root, "tests/ui/workflow-actions.ts"),
    "@/app/painel/importacoes/actions": path.join(root, "tests/ui/workflow-actions.ts"),
    "@/app/painel/importacoes/review-actions": path.join(root, "tests/ui/workflow-actions.ts"),
    "@/app/painel/importacoes/production-actions": path.join(root, "tests/ui/workflow-actions.ts"),
    "@/app/painel/importacoes/quick-actions": path.join(root, "tests/ui/workflow-actions.ts"),
    "@/app/painel/notas/email-actions": path.join(root, "tests/ui/workflow-actions.ts"),
    "@/app/painel/notas/email-teste/actions": path.join(root, "tests/ui/workflow-actions.ts"),
    "@/app/painel/notas/diagnostic-actions": path.join(root, "tests/ui/workflow-actions.ts"),
    "@/app/painel/notas/danfse-diagnostic-actions": path.join(root, "tests/ui/workflow-actions.ts"),
    "@/app/painel/notas/receipt-diagnostic-actions": path.join(root, "tests/ui/workflow-actions.ts"),
    "@/app/painel/notas/actions": path.join(root, "tests/ui/workflow-actions.ts"),
    "next/navigation": path.join(root, "tests/ui/navigation.ts"),
    "next/link": path.join(root, "tests/ui/link.tsx"),
  } });
  server = createServer(async (req, res) => {
    try {
      const files = {
        "/brand/rex-logo.png": [path.join(root,"public/brand/rex-logo.png"),"image/png"],
        "/brand/rex-logo-small.webp": [path.join(root,"public/brand/rex-logo-small.webp"),"image/webp"],
        "/bundle.js": [path.join(output, "bundle.js"), "text/javascript"],
        "/globals.css": [path.join(root, "src/app/globals.css"), "text/css"],
        "/experience.css": [path.join(root, "src/app/experience.css"), "text/css"],
        "/panel.css": [path.join(root, "src/app/painel/panel.css"), "text/css"],
        "/outfit.woff2": [path.join(root, "node_modules/@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2"), "font/woff2"],
        "/mono.woff2": [path.join(root, "node_modules/@fontsource/dm-mono/files/dm-mono-latin-400-normal.woff2"), "font/woff2"],
      };
      if (files[req.url]) { const [file, type] = files[req.url]; res.setHeader("Content-Type", type); res.end(await readFile(file)); return; }
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end('<!doctype html><html lang="pt-BR"><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/globals.css"><link rel="stylesheet" href="/experience.css"><link rel="stylesheet" href="/panel.css"><style>@font-face{font-family:"Outfit Variable";src:url(/outfit.woff2) format("woff2");font-weight:100 900}@font-face{font-family:"DM Mono";src:url(/mono.woff2) format("woff2")}</style></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>');
    } catch { res.statusCode = 500; res.end("Fixture unavailable"); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/chromium", headless: true });
  const page = await browser.newPage();
  const errors = [];
  const requests = [];
  page.on("pageerror", error => errors.push(error.name));
  page.on("request", request => requests.push({ method: request.method(), url: request.url() }));
  for(const width of [1440,820,390,320]){
    await page.emulateMedia({reducedMotion:"reduce"});await page.setViewportSize({width,height:1000});
    await page.goto(origin+'/?screen=overview&deadline=2026-12-03T12:00:00Z');await page.locator('.overview-dashboard').waitFor();await page.evaluate(()=>document.fonts.ready);
    const deadline = page.getByRole('region',{name:'Comissão da Shopee: lembrete de dezembro de 2026'});
    assert.match(await deadline.innerText(),/03\/12\/2026/);
    assert.equal(await deadline.getByRole('link',{name:'Emitir nota avulsa'}).getAttribute('href'),'/painel/notas/nova?empresa=test-company');
    assert.match(await deadline.getByRole('link',{name:'Como enviar o PDF'}).getAttribute('href'),/^https:\/\/help\.shopee\.com\.br/);
    assert.equal(await page.getByRole('heading',{name:'Últimos lotes',exact:true}).count(),1);
    assert.match(await page.locator('.overview-batch-row').innerText(),/Autorizadas/);
    assert.match(await page.locator('.overview-batch-row').innerText(),/2500 notas/);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:path.join(root,`shots/polish/overview-${width}.png`),fullPage:true});
    await page.goto(origin+'/?screen=notas');await page.locator('.invoice-browser').waitFor();
    assert.equal(await page.locator('.fiscal-operation:visible').count(),4);
    await page.getByRole('button',{name:/^Precisa de atenção/}).click();assert.equal(await page.locator('.fiscal-operation:visible').count(),1);
    assert.match(await page.locator('.fiscal-operation:visible').innerText(),/Resultado incerto/);
    await page.getByRole('button',{name:'Limpar filtros',exact:true}).click();
    await page.getByRole('searchbox',{name:'Buscar nas notas desta página'}).fill('aurora');
    await page.waitForFunction(()=>[...document.querySelectorAll('.fiscal-operation')].filter(e=>e.checkVisibility()).length===1);
    await page.getByRole('button',{name:'Limpar filtros',exact:true}).click();await page.waitForFunction(()=>[...document.querySelectorAll('.fiscal-operation')].filter(e=>e.checkVisibility()).length===4);
    await page.getByRole('searchbox').fill('30/11/2026');await page.waitForFunction(()=>[...document.querySelectorAll('.fiscal-operation')].filter(e=>e.checkVisibility()).length===4);
    await page.getByRole('searchbox').fill('nenhuma-loja');await page.getByRole('status').filter({hasText:'Nenhuma nota corresponde'}).waitFor();
    await page.getByRole('button',{name:'Limpar filtros',exact:true}).click();await page.waitForFunction(()=>[...document.querySelectorAll('.fiscal-operation')].filter(e=>e.checkVisibility()).length===4);
    assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0,'filters have no fiscal or database write effect');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:path.join(root,`shots/polish/notas-${width}.png`),fullPage:true});
    await page.goto(origin+'/?screen=revisao');const modal=page.getByRole('dialog');await modal.waitFor();
    await modal.evaluate(async el=>{await Promise.allSettled(el.getAnimations({subtree:true}).map(a=>a.finished));});
    assert.ok(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth));
    assert.equal(await modal.locator('.review-note-row').count(),4);
    await page.screenshot({path:path.join(root,`shots/polish/review-${width}.png`),fullPage:true});
    for(const variant of ['pending','complete','no-email','email-issue']){
     await page.goto(origin+'/?screen=batch-summary&case='+variant);await page.locator('.batch-progress').waitFor();
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'summary has no document overflow');
     const text=await page.locator('.batch-progress').innerText();
     if(variant==='pending'){assert.match(text,/100 \/ 501/);assert.match(text,/400/);assert.match(text,/pendências/);}
     if(variant==='complete'){assert.match(text,/14 \/ 14/);assert.match(text,/não comprova chegada/);}
     if(variant==='no-email')assert.match(text,/não solicitado/);
     if(variant==='email-issue')assert.match(text,/2 entregas precisam/);
     if(variant==='pending')await page.screenshot({path:path.join(root,`shots/polish/batch-summary-${width}.png`),fullPage:true});
    }
    console.log(`Panel polish ${width}px: real shared overview, truthful batch status, local page filters, empty/clear controls, review and no page overflow.`);
  }
  await page.goto(origin+'/?screen=overview&deadline=2026-12-04T03:00:00Z');
  await page.locator('.overview-dashboard').waitFor();
  assert.equal(await page.locator('.shopee-deadline-notice').count(),0);
  await page.goto(origin+'/?screen=overview&deadline=2027-01-01T03:00:00Z');
  await page.locator('.overview-dashboard').waitFor();
  assert.match(await page.locator('.shopee-deadline-notice').innerText(), /janeiro de 2027/);
  assert.match(await page.locator('.shopee-deadline-notice').innerText(), /03\/01\/2027/);
  await page.addInitScript(()=>{if(location.search.includes('fastpoll')){const original=window.setTimeout.bind(window);window.setTimeout=((fn,ms,...args)=>original(fn,ms>=8000?20:ms,...args));Object.defineProperty(document,'visibilityState',{get:()=>window.auditHidden?'hidden':'visible'});}});
  await page.goto(origin+'/?screen=batch-summary&fastpoll');await page.waitForFunction(()=>window.workflowUiTest.refreshes>=10);
  await page.evaluate(()=>window.auditHidden=true);const refreshes=await page.evaluate(()=>window.workflowUiTest.refreshes);await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>window.workflowUiTest.refreshes),refreshes,'hidden tab makes no network refresh');
  await page.evaluate(()=>window.auditHidden=false);await page.waitForFunction(n=>window.workflowUiTest.refreshes>n,refreshes);
  await page.goto(origin+'/?screen=batch-summary&case=complete&fastpoll');await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>window.workflowUiTest.refreshes??0),0,'completed batches stop polling');
  assert.deepEqual(errors,[]);
  assert.ok(requests.every(request=>request.method==="GET"),"visual review must never submit real actions");
}finally{await browser?.close();if(server?.listening)await new Promise(resolve=>server.close(resolve));await rm(output,{recursive:true,force:true});}
