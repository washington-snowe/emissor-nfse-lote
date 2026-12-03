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
const fixture = path.join(root, "tests/fixtures/shopee-seller-monthly-v1.csv");
let browser;
let server;
try {
  await mkdir(path.join(root, "shots/reports"), { recursive: true });
  await build({ entryPoints: [path.join(root, "tests/ui/report-entry.tsx")], bundle: true, jsx: "automatic", outfile: path.join(output, "bundle.js"), tsconfig: path.join(root, "tsconfig.json"), alias: {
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
  for (const width of [1440, 1024, 820, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width < 640 ? 844 : 900 });
    await page.goto(origin);
    assert.equal(await page.getByRole("link", { name: "Segurança", exact: true }).count(), 0);
    assert.equal(await page.getByText("Configurar autenticador", { exact: true }).count(), 0);
    await page.getByLabel("Empresa emissora").selectOption("test-company-a");
    await page.getByLabel("Relatório mensal da Shopee", { exact: true }).setInputFiles(fixture);
    requests.length = 0;
    await page.getByRole("button", { name: "Conferir relatório", exact: true }).click();
    await page.getByRole("heading", { name: "Comissões por vendedor." }).waitFor();
    assert.equal(await page.locator("tbody tr").count(), 4);
    assert.equal(await page.locator(".report-totals").innerText(), "Linhas de vendedores\n4\nMês de conclusão\n10/2026\nTotal informado nas linhas\nR$ 11,00");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Page overflow at ${width}`);
    assert.ok(!requests.some(request => request.method !== "GET"), "local preview must not upload the file");
    assert.ok(!requests.some(request => !request.url.startsWith(origin)), "local preview must not contact a third party");
    await page.waitForFunction(() => document.activeElement.id === "report-result-title");
    const inspectButton = page.getByRole("button", { name: "Conferir relatório", exact: true });
    await inspectButton.hover();
    await page.waitForTimeout(180);
    assert.ok(await inspectButton.evaluate(element => getComputedStyle(element).getPropertyValue("--bg").trim() !== ""));
    assert.notEqual(await inspectButton.evaluate(element => getComputedStyle(element).backgroundColor), "rgba(0, 0, 0, 0)", "hover must keep a visible button background");
    await page.mouse.move(0, 0);
    await page.screenshot({ path: path.join(root, `shots/reports/${width}.png`), fullPage: true });
    console.log(`Reports ${width}px: local CSV, exact totals, result focus, no page overflow or upload`);
  }
  await page.getByLabel("Empresa emissora").selectOption("test-company-b");
  assert.equal(await page.locator("tbody tr").count(), 0);
  await page.getByRole("button", { name: "Conferir relatório", exact: true }).click();
  await page.getByRole("heading", { name: "Comissões por vendedor." }).waitFor();
  assert.ok((await page.locator(".report-result-heading").innerText()).includes("Empresa sintética B"));
  await page.locator(".report-seller-details summary").nth(2).click();
  await page.getByText("loja-c@empresa.example", { exact: true }).waitFor({state: "visible"});
  await page.getByRole("button", { name: "Limpar arquivo", exact: true }).click();
  assert.equal(await page.locator("tbody tr").count(), 0);
  assert.equal(await page.locator("#report-file").inputValue(), "");
  console.log("Reports: company change invalidates preview; foreign seller details remain visible; clear discards file");

  await page.getByLabel("Relatório mensal da Shopee", { exact: true }).setInputFiles({ name: "unknown.csv", mimeType: "text/csv", buffer: Buffer.from("unknown,layout\na,b") });
  await page.getByRole("button", { name: "Conferir relatório", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "não corresponde" }).waitFor();
  assert.equal(await page.locator("tbody tr").count(), 0);
  await page.getByLabel("Relatório mensal da Shopee", { exact: true }).setInputFiles({ name: "large.csv", mimeType: "text/csv", buffer: Buffer.alloc(512 * 1024 + 1, 65) });
  await page.getByRole("button", { name: "Conferir relatório", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "até 512 KB" }).waitFor();
  console.log("Reports: unknown layout and oversized file fail without a partial preview");

  await page.goto(origin);
  await page.getByLabel("Empresa emissora").selectOption("test-company-a");
  await page.getByLabel("Relatório mensal da Shopee", { exact: true }).setInputFiles(fixture);
  await page.evaluate(() => {
    const original = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      await new Promise(resolve => setTimeout(resolve, 300));
      return original.call(this);
    };
  });
  await page.getByRole("button", { name: "Conferir relatório", exact: true }).click();
  await page.getByRole("button", { name: "Limpar arquivo", exact: true }).click();
  await page.waitForTimeout(500);
  assert.equal(await page.locator("tbody tr").count(), 0);
  await page.reload();
  assert.equal(await page.locator("tbody tr").count(), 0);
  assert.equal(await page.locator("#report-file").inputValue(), "");
  await page.goto(`${origin}/?empty=1`);
  await page.getByRole("heading", { name: "Primeiro, cadastre sua empresa." }).waitFor();
  assert.equal(await page.locator('input[type="file"]').count(), 0);

  await page.goto(`${origin}/?persist=1`);
  await page.getByLabel("Empresa emissora").selectOption("test-company-a");
  await page.getByLabel("Relatório mensal da Shopee", { exact: true }).setInputFiles(fixture);
  await page.getByRole("button", { name: "Conferir relatório", exact: true }).click();
  await page.getByRole("heading", { name: "Comissões por vendedor." }).waitFor();
  assert.equal(await page.evaluate(() => window.workflowUiTest.calls), 0);
  await page.getByRole("button", { name: "Salvar importação", exact: true }).click();
  await page.getByRole("link", { name: "Abrir importação", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.workflowUiTest.calls), 1);
  assert.equal(await page.evaluate(() => window.workflowUiTest.companyId), "test-company-a");
  assert.ok(await page.evaluate(() => window.workflowUiTest.fileSize > 0));
  console.log("Reports: explicit save hands original File and selected company to the test boundary exactly once");

  await page.goto(`${origin}/?screen=upload`);
  assert.equal(await page.getByRole("button",{name:"Conferir relatório",exact:true}).count(),0);
  await page.getByLabel("Relatório mensal da Shopee",{exact:true}).setInputFiles(fixture);
  await page.waitForFunction(()=>Boolean(window.workflowUiTest.path));
  assert.equal(await page.locator('.report-result, .report-table').count(),0,"automatic upload must not show a second list before the review opens");
  assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),1);
  assert.equal(await page.evaluate(()=>window.workflowUiTest.path),"/painel/importacoes?empresa=test-company-a&relatorio=00000000-0000-4000-8000-000000000088");
  await page.goto(`${origin}/?screen=upload`);
  await page.getByLabel("Relatório mensal da Shopee",{exact:true}).setInputFiles({name:"wrong.csv",mimeType:"text/csv",buffer:Buffer.from("not,the,expected,layout\n1,2,3,4")});
  await page.getByRole("alert").filter({hasText:"não corresponde"}).waitFor();
  assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0,"automatic import must not upload an unsupported layout");
  for(const width of [1440,768,390]){
    await page.setViewportSize({width,height:844});await page.goto(`${origin}/?screen=quick&production=1`);
    const consent=page.getByRole('checkbox',{name:/Revisei os valores/}),submit=page.getByRole('button',{name:'Confirmar e emitir em produção'});
    assert.equal(await page.locator('.quick-review-dialog .review-note-row').count(),4,'all source rows remain visible as expandable summaries');
    await page.locator('.review-note-row > summary').first().click();
    assert.ok(await submit.isDisabled());assert.ok((await consent.locator('..').innerText()).includes('emissão em produção'));
    assert.ok((await consent.locator('..').innerText()).includes('DANFS-e aos e-mails exibidos'));
    await page.getByText('Envio ao vendedor: seller-2@example.com',{exact:true}).waitFor({state:'visible'});
    assert.equal(await page.getByRole('link',{name:'Emitir avulsa',exact:true}).count(),0);
    await consent.check();await submit.click();await page.getByRole('alert').filter({hasText:'Falha sintética'}).waitFor();
    assert.equal(await page.evaluate(()=>window.workflowUiTest.submittedEnvironment),'production');assert.equal(await page.evaluate(()=>window.workflowUiTest.emailOptIn),'on');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:path.join(root,`shots/reports/production-${width}.png`),fullPage:true});
  }
  await page.goto(`${origin}/?screen=quick&production=1&production-check=1`);
  await page.getByRole('button',{name:'Confirmar e emitir em produção'}).waitFor();
  await page.waitForFunction(()=>window.workflowUiTest.productionChecks===1&&window.workflowUiTest.productionVerified);
  await page.waitForFunction(()=>!document.querySelector('.quick-review-dialog-body')?.textContent.includes('Acesso à produção'));
  assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0,'automatic preflight must not confirm or issue');
  assert.ok(!await page.getByRole('checkbox',{name:/Revisei os valores/}).isChecked());
  await page.getByRole('checkbox',{name:/Revisei os valores/}).check();assert.ok(await page.getByRole('button',{name:'Confirmar e emitir em produção'}).isEnabled());
  await page.goto(`${origin}/?screen=operations&production=1`);
  const productionCard=page.locator('.invoice-list-row').filter({hasText:'Tomador sintético C'});
  await productionCard.getByText('Autorizada em produção',{exact:true}).waitFor();
  await productionCard.locator('summary').click();
  assert.ok(await productionCard.getByRole('link',{name:'Baixar DANFS-e'}).getAttribute('href').then(href=>href.endsWith('/danfse')));
  assert.equal(await productionCard.getByRole('button',{name:'Conferir DANFS-e'}).count(),0);
  console.log('Production UI: explicit real issuance/email consent, automatic read-only access check without issuing, private XML/DANFSe links and no overflow at 3 widths.');

  for (const width of [1440,768,390,320]) {
    await page.setViewportSize({width,height:width<640?640:1000});
    await page.goto(`${origin}/?screen=standalone&production=1&email=1`);
    await page.getByLabel('Quanto você vai faturar?',{exact:false}).fill('12,34');
    await page.getByRole('button',{name:'Revisar nota',exact:true}).click();
    const single=page.getByRole('dialog',{name:'Confira sua nota'});
    await single.getByText('R$ 12,34',{exact:true}).waitFor();
    const confirm=single.getByRole('button',{name:'Confirmar e emitir em produção',exact:true});
    assert.ok(await confirm.isDisabled());assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0);
    await single.getByRole('checkbox').check();
    await page.screenshot({path:path.join(root,`shots/reports/individual-review-${width}.png`),fullPage:true});
    const bounds=await single.boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width+1);
    const buttonBounds=await confirm.boundingBox();assert.ok(buttonBounds.y+buttonBounds.height<=await page.evaluate(()=>innerHeight));
    await single.getByRole('button',{name:'Voltar e editar'}).click();
    assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0);
    assert.equal(await page.getByLabel('Quanto você vai faturar?',{exact:false}).inputValue(),'12,34');
    await page.getByRole('button',{name:'Revisar nota',exact:true}).click();
    assert.ok(!await single.getByRole('checkbox').isChecked());
    await single.getByRole('checkbox').check();await confirm.click();
    await single.getByRole('alert').filter({hasText:'Falha sintética preserva'}).waitFor();
    await confirm.click();await page.getByRole('link',{name:'Acompanhar operação'}).waitFor();
    const requests=await page.evaluate(()=>window.workflowUiTest.requestIds);assert.equal(requests[0],requests[1]);
    assert.equal(await page.evaluate(()=>window.workflowUiTest.submittedEnvironment),'production');
    assert.equal(await page.evaluate(()=>window.workflowUiTest.emailOptIn),null);
    await page.getByRole('button',{name:'Preparar outra nota'}).click();
    await page.getByLabel('Quanto você vai faturar?',{exact:false}).fill('7,89');
    await page.getByText('Alterar dados da nota',{exact:true}).click();
    await page.locator('[name="single-recipient.email"]').fill('fixture@example.com');
    await page.getByRole('checkbox',{name:/Enviar o XML/}).check();
    await page.getByRole('button',{name:'Revisar nota',exact:true}).click();
    await single.getByText(/por e-mail para fixture@example.com/).waitFor();
    await single.getByRole('checkbox').check();await confirm.click();
    await page.getByRole('link',{name:'Acompanhar operação'}).waitFor();
    assert.equal(await page.evaluate(()=>window.workflowUiTest.emailOptIn),'on');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.goto(`${origin}/?screen=standalone&production=1&unverified=1`);
  assert.ok(await page.getByRole('button',{name:'Revisar nota',exact:true}).isDisabled());
  assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0);
  console.log('Individual production UI: review before dispatch, fresh consent after edits, stable retry ID, optional email and pending access guard at 4 viewport widths.');


  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:width<640?640:900});
    await page.goto(`${origin}/?screen=quick&production=1`);
    const modal=page.getByRole('dialog'),footer=modal.locator('.quick-review-confirm'),body=modal.locator('.quick-review-dialog-body');
    const consent=footer.getByRole('checkbox',{name:/Revisei os valores/}),emit=footer.getByRole('button',{name:'Confirmar e emitir em produção',exact:true});
    await modal.getByText('Alterar dados',{exact:true}).click();
    await modal.locator('[name="competenceDate"]').fill('2026-11-01');await consent.check();
    await body.evaluate(element=>{element.scrollTop=element.scrollHeight;});
    await footer.getByRole('status').filter({hasText:'Os dados foram alterados'}).waitFor();assert.ok(await emit.isDisabled());
    const feedback=await footer.locator('#quick-review-hint').boundingBox(),emitBox=await emit.boundingBox();
    assert.ok(feedback.y>=0&&emitBox.y+emitBox.height<=(width<640?640:900),'pending reason and emission button must remain on screen');
    assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0);
    await footer.getByRole('button',{name:'Conferir prévia',exact:true}).click();
    assert.ok(!await consent.isChecked());assert.ok(await emit.isDisabled());
    await page.waitForFunction(()=>document.querySelector('.quick-review .report-totals')?.textContent.includes('01/11/2026'));
    assert.ok(!await consent.isChecked(),'refresh must require consent to the new summary');await consent.check();assert.ok(await emit.isEnabled());
    assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0,'footer refresh must not emit or enroll a batch');
    await page.screenshot({path:path.join(root,`shots/reports/review-footer-${width}.png`),fullPage:true});

    await page.goto(`${origin}/?screen=quick&production=1&production-check=1&production-failure=1`);
    const blockedFooter=page.locator('.quick-review-confirm'),blockedBody=page.locator('.quick-review-dialog-body');
    await page.getByText('A verificação de produção sintética não foi concluída. Confira o diagnóstico.',{exact:true}).waitFor();
    await blockedFooter.getByRole('checkbox',{name:/Revisei os valores/}).check();await blockedBody.evaluate(element=>{element.scrollTop=element.scrollHeight;});
    assert.ok(await blockedFooter.getByRole('button',{name:'Confirmar e emitir em produção',exact:true}).isDisabled());
    await blockedFooter.getByRole('status').filter({hasText:'O acesso à produção ainda precisa ser confirmado'}).waitFor();
    const blockedHint=await blockedFooter.locator('#quick-review-hint').boundingBox();assert.ok(blockedHint.y>=0);
    await blockedFooter.getByRole('button',{name:'Ver pendência de produção',exact:true}).click();
    assert.equal(await page.getByRole('button',{name:'Copiar diagnóstico de produção',exact:true}).count(),0);
    assert.ok(await page.getByRole('button',{name:'Verificar produção novamente',exact:true}).isVisible());
    assert.equal(await page.evaluate(()=>window.workflowUiTest.productionChecks),1,'viewing the existing diagnostic must not recheck access');
    assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0,'a checkbox cannot bypass missing production access');
    assert.ok(await modal.evaluate(element=>element.scrollWidth<=element.clientWidth));
    await page.screenshot({path:path.join(root,`shots/reports/production-pending-footer-${width}.png`),fullPage:true});
  }
  await page.goto(`${origin}/?screen=quick&production=1&preview-error=1`);
  await page.getByText('Alterar dados',{exact:true}).click();await page.locator('[name="competenceDate"]').fill('2026-11-01');
  await page.locator('.quick-review-confirm').getByRole('button',{name:'Conferir prévia',exact:true}).click();
  await page.locator('.quick-review-confirm').getByRole('alert').filter({hasText:'Não foi possível atualizar a prévia'}).waitFor();
  await page.getByRole('checkbox',{name:/Revisei os valores/}).check();assert.ok(await page.getByRole('button',{name:'Confirmar e emitir em produção',exact:true}).isDisabled());
  assert.equal(await page.locator('[name="competenceDate"]').inputValue(),'2026-11-01');assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0);
  const failedButton=await page.getByRole('button',{name:'Confirmar e emitir em produção',exact:true}).boundingBox();assert.ok(failedButton.y+failedButton.height<=await page.evaluate(()=>innerHeight),'failed refresh must keep its error and confirmation on screen');
  console.log('Review footer: pending reason stays next to confirmation at 3 widths; refresh reads edited fields and requires fresh consent; failed production check reveals its diagnostic without bypassing guards or issuing.');

  await page.goto(`${origin}/?screen=quick&transmission-off=1`);
  await page.getByText(/Você pode marcar a revisão e preparar o lote/).waitFor();
  await page.getByRole("checkbox",{name:/Revisei os valores/}).check();
  assert.equal(await page.getByRole("button",{name:"Confirmar e emitir em homologação",exact:true}).isDisabled(),false,"disabled transmission must not disable review or preparation");
  assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0);
  await page.goto(`${origin}/?screen=quick&preview-pending=1`);
  await page.getByRole("checkbox",{name:/Revisei os valores/}).check();
  assert.equal(await page.getByRole("button",{name:"Confirmar e emitir em homologação",exact:true}).isDisabled(),true,"review acknowledgement cannot bypass invalid preview");
  assert.ok(await page.locator('#quick-review-hint').innerText().then(text=>text.includes('vigência do perfil fiscal')));
  assert.equal(await page.getByRole("checkbox",{name:/Revisei os valores/}).getAttribute('aria-describedby'),'quick-review-hint');
  await page.getByRole("button",{name:"Conferir prévia",exact:true}).click();
  await page.getByText(/Conferindo a prévia\. Aguarde/).waitFor();
  assert.equal(await page.getByRole("checkbox",{name:/Revisei os valores/}).isDisabled(),true,"only an actual in-flight refresh disables the checkbox");
  await page.waitForFunction(()=>!document.querySelector('#quick-review-hint')?.textContent.includes('Conferindo a prévia. Aguarde'));
  assert.equal(await page.getByRole("checkbox",{name:/Revisei os valores/}).isChecked(),false,"refresh completion requires fresh consent for the newly displayed data");
  assert.equal(await page.getByRole("checkbox",{name:/Revisei os valores/}).isDisabled(),false);
  assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0);
  console.log('Review checkbox: transmission warning permits acknowledgement; invalid preview still blocks emission; pending reason and refresh are adjacent and accessible; new data clears consent');
  for(const width of [1440,820,390,320]){
    await page.setViewportSize({width,height:width<640?640:900});await page.goto(`${origin}/?screen=quick&many-notes=1`);
    const modal=page.getByRole('dialog',{name:'Revise e emita seu lote.',exact:true});
    await modal.waitFor();
    assert.equal(await modal.evaluate(element=>element.matches(':modal')),true,'review must use a real modal with an inert background');
    assert.equal(await modal.locator('.review-note-list').count(),1,'only one review list must exist');
    assert.equal(await modal.locator('.review-note-row').count(),38);
    assert.equal(await page.evaluate(()=>document.body.style.overflow),'hidden');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'quick-review-title');
    const bounds=await modal.boundingBox();assert.ok(bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=width&&bounds.y+bounds.height<=(width<640?640:900)+1,`Modal bounds ${width}`);
    const body=modal.getByRole('region',{name:'Dados e notas para revisão',exact:true});
    assert.ok(await body.evaluate(element=>element.scrollHeight>element.clientHeight),`Review must scroll inside the popup at ${width}`);
    const submit=modal.getByRole('button',{name:'Confirmar e emitir em homologação',exact:true});
    await modal.evaluate(async element => {
      await Promise.all(element.getAnimations().map(animation => animation.finished.catch(() => undefined)));
    });
    const before=await submit.boundingBox();
    await body.evaluate(element=>{element.scrollTop=element.scrollHeight;});
    const after=await submit.boundingBox();assert.equal(after.y,before.y,'confirmation stays fixed while the notes scroll');
    assert.ok(after.y+after.height<=(width<640?640:900),`Confirmation visible ${width}`);
    assert.ok(await modal.evaluate(element=>element.scrollWidth<=element.clientWidth),`No popup overflow ${width}`);
    await modal.getByRole('checkbox',{name:/Revisei os valores/}).check();
    await page.screenshot({path:path.join(root,`shots/reports/quick-dialog-${width}.png`),fullPage:true});
    // Native dialogs may let Tab reach browser chrome (activeElement=body), never background controls.
    for(let i=0;i<8;i++){await page.keyboard.press('Tab');assert.ok(await modal.evaluate(element=>element.contains(document.activeElement)||document.activeElement===document.body),'keyboard cannot focus background controls while the modal is open');}
    await page.keyboard.press('Escape');await modal.waitFor({state:'hidden'});
    await page.waitForFunction(()=>document.body.style.overflow!=='hidden');
    assert.equal(await page.evaluate(()=>document.body.style.overflow),'');
    assert.equal(await page.getByRole('button',{name:'Revisar notas',exact:true}).evaluate(element=>document.activeElement===element),true,'closing restores focus to the review button');
    assert.equal(await page.locator('.review-note-list:visible').count(),0,'closed review leaves no second list on the page');
    await page.getByRole('button',{name:'Revisar notas',exact:true}).click();await modal.waitFor();
    assert.equal(await modal.getByRole('checkbox',{name:/Revisei os valores/}).isChecked(),false,'reopening never reuses review consent');
    await modal.getByRole('button',{name:'Fechar revisão',exact:true}).click();await modal.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0,'opening, scrolling and closing cannot queue invoices');
    console.log(`Review popup ${width}px: one list of 38 notes, internal scrolling, fixed confirmation, trapped/restored focus, close/reopen clears consent, no invoice queued`);
  }
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${origin}/?screen=quick&foreign-address=1`);
    const row = page.locator('.review-note-row[data-row="2"]');
    await row.locator('summary').click();
    const consent = page.getByRole('checkbox', { name: /Revisei os valores/ });
    const confirm = page.getByRole('button', { name: 'Confirmar e emitir em homologação', exact: true });
    assert.equal(await row.getByRole('checkbox', { name: 'Informar endereço no exterior', exact: true }).isChecked(), false);
    assert.equal(await row.locator('[name="row-2.address.postalCode"]').count(), 0);
    await consent.check();assert.equal(await confirm.isEnabled(), true, 'permitted absence must not block a valid preview');
    const address = row.getByRole('checkbox', { name: 'Informar endereço no exterior', exact: true });
    await address.check();await row.locator('[name="row-2.address.street"]').fill('Endereço parcial sintético');
    await address.uncheck();assert.equal(await consent.isChecked(), false, 'edits invalidate consent');
    await page.getByRole('button', { name: 'Atualizar prévia', exact: true }).click();
    await page.waitForFunction(() => Boolean(window.workflowUiTest.reviewJson));
    await page.waitForFunction(() => !document.querySelector('#quick-review-hint')?.textContent.includes('Conferindo a prévia'));
    const input = JSON.parse(await page.evaluate(() => window.workflowUiTest.reviewJson));
    assert.equal(input.recipients.length, 4, 'no source row may disappear');
    assert.equal(input.recipients[0].person.address, undefined, 'an explicitly omitted optional address is not fabricated');
    assert.equal(input.recipients[0].person.kind, 'no_nif');assert.equal(input.recipients[0].foreignAmount, '1.10');
    assert.equal(await consent.isChecked(), false);await consent.check();assert.ok(await confirm.isEnabled());
    assert.equal(await page.evaluate(() => window.workflowUiTest.calls), 0, 'refreshing the preview must not send notes');
    await page.goto(`${origin}/?screen=quick&foreign-address=1&nif-required=1`);
    assert.equal(await page.locator('.review-note-row').count(), 4, 'even a blocked preview keeps every line visible');
    const blocked = page.locator('.review-note-row[data-row="2"]');
    assert.match(await blocked.locator('summary').innerText(), /Precisa de atenção/);
    await blocked.locator('summary').click();
    await blocked.getByRole('alert').waitFor({ state: 'visible' });
    assert.ok(await blocked.getByRole('checkbox', { name: 'Informar endereço no exterior', exact: true }).isDisabled());
    await page.getByRole('checkbox', { name: /Revisei os valores/ }).check();
    assert.ok(await page.getByRole('button', { name: 'Confirmar e emitir em homologação', exact: true }).isDisabled());
    await blocked.locator('summary').click();
    await page.getByRole('button', { name: 'Atualizar prévia', exact: true }).click();
    await page.waitForFunction(() => Boolean(window.workflowUiTest.reviewJson));
    assert.equal(await page.evaluate(() => window.workflowUiTest.calls), 0, 'refresh of incomplete rows never queues a note');
    assert.ok(await page.getByRole('dialog').evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.screenshot({ path: path.join(root, `shots/reports/review-lines-${width}.png`), fullPage: true });
    console.log(`Review rows ${width}px: optional address allowed, all lines preserved, stale consent cleared, NIF requirement explained and enforced`);
  }
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:640});await page.goto(`${origin}/?screen=quick&email-mode=1`);
    const modal=page.getByRole('dialog',{name:'Revise e emita seu lote.',exact:true});await modal.waitFor();
    assert.equal(await modal.getByText(/Envio ao vendedor:/).count(),4);
    assert.ok(await modal.getByText(/somente o endereço de teste configurado/).isVisible());
    await modal.getByRole('checkbox',{name:/entrega dos documentos no e-mail de teste/}).check();
    const submit=modal.getByRole('button',{name:'Confirmar e emitir em homologação',exact:true});
    const box=await submit.boundingBox();assert.ok(box.y+box.height<=640,'email consent footer must stay visible');
    await submit.click();await page.getByRole('alert').filter({hasText:'Falha sintética preserva'}).waitFor();
    assert.equal(await page.evaluate(()=>window.workflowUiTest.emailOptIn),'on');
    assert.ok(await modal.evaluate(element=>element.scrollWidth<=element.clientWidth));
    console.log(`Email review ${width}px: per-seller destinations, test-only disclosure, explicit opt-in, fixed confirmation, no external email`);
  }
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:900});await page.goto(`${origin}/?screen=quick&validity-case=1`);
    await page.getByRole("heading",{name:"A competência está certa? Ajuste a vigência do serviço.",exact:true}).waitFor();
    const consent=page.getByRole("checkbox",{name:/Revisei os valores/});await consent.check();
    assert.equal(await page.getByRole("button",{name:"Confirmar e emitir em homologação",exact:true}).isDisabled(),true);
    await page.getByRole("button",{name:/Os mesmos parâmetros já valiam em 31\/10\/2026/}).click();
    await page.getByRole("status").filter({hasText:"Vigência conferida"}).waitFor();
    assert.equal(await consent.isChecked(),false);assert.equal(await consent.isDisabled(),false);
    assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0,"validity adjustment does not queue notes");
    assert.equal(await page.evaluate(()=>window.workflowUiTest.validityAdjustments),1);
    const adjustedInput=JSON.parse(await page.evaluate(()=>window.workflowUiTest.validityInput));assert.equal(adjustedInput.competenceDate,"2026-10-31");
    assert.equal(await page.locator('[name="competenceDate"]').inputValue(),"2026-10-31");
    await consent.check();assert.equal(await page.getByRole("button",{name:"Confirmar e emitir em homologação",exact:true}).isDisabled(),false);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`Validity adjustment overflow ${width}`);
    console.log(`Profile validity ${width}px: date-only acknowledgement, competence preserved, consent reset and no invoice queued`);
  }
  for(const width of [1440,820,390,320]){
    await page.setViewportSize({width,height:900});await page.goto(`${origin}/?screen=quick`);
    const consent=page.getByRole("checkbox",{name:/Revisei os valores/});
    const submit=page.getByRole("button",{name:"Confirmar e emitir em homologação",exact:true});
    await page.getByRole("heading",{name:"Revise e emita seu lote.",exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0);
    assert.equal(await submit.isDisabled(),true);assert.equal(await consent.isChecked(),false);
    assert.equal(await page.locator('.quick-review .review-note-row').count(),4);
    assert.equal(await page.locator('[name="commissionType"]').inputValue(),"Comissões sintéticas Shopee");
    assert.equal(await page.locator('[name="competenceDate"]').inputValue(),"2026-10-31");
    assert.equal(await page.locator('[name="evidenceReference"]').inputValue(),"Modelo sintético para teste");
    assert.equal(await page.locator('#review-recipient').inputValue(),"single_recipient");
    assert.equal(await page.locator('#review-grouping').inputValue(),"per_row");
    if(width<=600)assert.ok(await page.locator('.quick-review .review-note-list').evaluate(element=>element.scrollWidth<=element.clientWidth),"mobile review must expose values without horizontal scrolling");
    await page.screenshot({path:path.join(root,`shots/reports/quick-review-${width}.png`),fullPage:true});
    await consent.check();await submit.click();
    await page.getByRole("alert").filter({hasText:"Falha sintética preserva"}).waitFor();
    assert.equal(await consent.isChecked(),true);await submit.click();
    await page.waitForFunction(()=>window.workflowUiTest.path==="/painel/notas/lotes/test-quick-batch");
    const ids=await page.evaluate(()=>window.workflowUiTest.requestIds);assert.equal(ids[0],ids[1],"retry must keep same request id");
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`Quick review overflow ${width}`);
    await page.goto(`${origin}/?screen=quick`);await page.getByText("Alterar dados",{exact:true}).click();
    await page.getByRole("checkbox",{name:/Revisei os valores/}).check();
    await page.locator('[name="competenceDate"]').fill("2026-11-01");
    assert.equal(await page.getByRole("checkbox",{name:/Revisei os valores/}).isChecked(),false);
    assert.equal(await page.getByRole("checkbox",{name:/Revisei os valores/}).isDisabled(),false,"dirty preview permits acknowledgement, while emission remains blocked until refreshed");
    assert.equal(await page.getByRole("button",{name:"Confirmar e emitir em homologação",exact:true}).isDisabled(),true);
    await page.getByRole("button",{name:"Atualizar prévia",exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.quick-review .report-totals')?.textContent.includes('01/11/2026'));
    assert.equal(await page.getByRole("checkbox",{name:/Revisei os valores/}).isChecked(),false);
    assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0,"editing/rebuilding a preview cannot enqueue a note");
    console.log(`Quick review ${width}px: prefilled import-page review, one consent/submit, stable retry, edits invalidate consent, no overflow`);
  }

  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:900});await page.goto(`${origin}/?screen=email-operations`);
    const cards=page.locator('.fiscal-operation');
    for (const card of await cards.all()) await card.locator('summary').click();
    await cards.nth(0).getByLabel('E-mail correto deste vendedor').fill('corrected@example.com');
    await cards.nth(0).getByRole('button',{name:'Tentar entregar novamente',exact:true}).click();
    await cards.nth(0).getByRole('status').filter({hasText:'Nova tentativa sintética'}).waitFor();
    assert.equal(await page.evaluate(()=>window.workflowUiTest.emailCorrection),'corrected@example.com');
    assert.equal(await cards.nth(1).getByRole('button').count(),0,'uncertain email cannot be resent');
    assert.equal(await cards.nth(2).getByRole('button').count(),0,'accepted email cannot be resent');
    assert.ok(await cards.nth(2).getByText(/ainda não comprova chegada/).isVisible());
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    console.log(`Email status ${width}px: missing email correction, uncertain/accepted cannot resend, acceptance is not delivery, no overflow or fiscal action`);
  }
  for (const width of [1440,390,320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${origin}/?screen=certificate`);
    await page.getByLabel("Arquivo A1 (.pfx ou .p12)", { exact: true }).setInputFiles({ name: "synthetic.pfx", mimeType: "application/x-pkcs12", buffer: Buffer.from("SYNTHETIC FIXTURE NOT A REAL CERTIFICATE") });
    await page.getByLabel("Senha do certificado, se definida", { exact: true }).fill("test-password-not-real");
    await page.getByRole("button", { name: "Proteger certificado", exact: true }).click();
    await page.getByText("Envio sintético conferido, sem armazenar certificado.", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.workflowUiTest.passwordLength), 22);
    assert.equal(await page.locator("#certificate-password").inputValue(), "");
    await page.getByRole("button", { name: "Verificar acesso à homologação", exact: true }).click();
    await page.getByText("Verificação sintética sem conexão fiscal.", { exact: true }).waitFor();
    await page.getByText("Documentação sintética pendente; nenhuma conexão oficial. Referência: NFSE_CONTRACT_PENDING.", { exact: true }).waitFor();
    assert.equal(await page.getByRole("link", {name:"Conferir dados fiscais", exact:true}).getAttribute("href"), "/painel/empresas/test-company/fiscal?secao=servico");
    await page.getByText("Detalhes da verificação", { exact: true }).click();
    await page.getByText(/Diagnóstico: nfse-adn-v1/).waitFor();
    await page.evaluate(() => Object.defineProperty(navigator, "clipboard", {configurable: true, value: {writeText: async text => {window.workflowUiTest.clipboard = text;}}}));
    await page.getByRole("button", {name: "Copiar diagnóstico", exact: true}).click();
    await page.getByText("Diagnóstico copiado.", {exact: true}).waitFor();
    assert.ok(await page.evaluate(() => window.workflowUiTest.clipboard?.includes("nfse-adn-v1")));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.equal(await page.getByRole("button", {name:"Copiar diagnóstico SEFIN",exact:true}).count(),0);
    await page.getByRole("button", {name:"Gerar diagnóstico da SEFIN",exact:true}).click();
    await page.getByText("Diagnóstico sintético, sem consulta fiscal.",{exact:true}).waitFor();
    await page.getByText(/Diagnóstico: nfse-sefin-v3/).waitFor();
    await page.getByRole("button",{name:"Copiar diagnóstico SEFIN",exact:true}).click();
    await page.getByText("Diagnóstico SEFIN copiado.",{exact:true}).waitFor();
    const sefinClipboard=await page.evaluate(()=>window.workflowUiTest.clipboard);
    assert.ok(sefinClipboard.includes("nfse-sefin-v3") && sefinClipboard.includes("HTTP 404 · JSON"));
    assert.ok(!sefinClipboard.includes("test-password-not-real"));
    assert.ok(sefinClipboard.includes("Representação do ambiente: número 0") && sefinClipboard.includes("compatibilidade restrita GET DPS"));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: path.join(root, `shots/reports/certificate-${width}.png`), fullPage: true });
    console.log(`Workflow ${width}px: A1 fixture form and cleared password, no overflow`);
  }
  for (const width of [1440, 820, 390, 320]) {
    await page.setViewportSize({width,height:900});
    await page.goto(`${origin}/?screen=automatic`);
    await page.getByRole("heading",{name:"Sua configuração MEI está salva.",exact:true}).waitFor();
    assert.equal(await page.locator(".mei-setup input, .mei-setup select, .mei-setup textarea, .mei-setup button").count(),0,"automatic setup has no required action or technical parameters");
    assert.equal(await page.getByRole("link",{name:"Importar notas em lote",exact:true}).getAttribute("href"),"/painel/importacoes?empresa=test-company");
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:path.join(root,`shots/reports/automatic-mei-${width}.png`),fullPage:true});
    await page.goto(`${origin}/?screen=automatic&simples=1`);
    await page.getByText(/Falta uma fonte dos dados da apuração/).waitFor();
    assert.equal(await page.getByRole("link",{name:"Importar notas em lote",exact:true}).count(),0,"missing Simples tax data must not be presented as configured");
    assert.equal(await page.locator(".mei-setup input, .mei-setup select, .mei-setup textarea").count(),0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    console.log(`Automatic setup ${width}px: no action/technical fields for MEI; honest Simples pending state`);
  }
  await page.clock.install();
  await page.goto(`${origin}/?screen=automatic-certificate`);
  await page.getByRole("status").filter({hasText:"automaticamente"}).waitFor();
  assert.equal(await page.locator(".certificate-automatic-status button").count(),0);
  await page.clock.runFor(6500);
  assert.ok(await page.evaluate(()=>window.workflowUiTest.refreshes>0),"pending automatic check refreshes without a click");
  await page.goto(`${origin}/?screen=automatic-certificate&status=verified&verified=1`);
  await page.getByRole("status").filter({hasText:"Cada nota ainda passa"}).waitFor();
  await page.clock.runFor(6500);
  assert.equal(await page.evaluate(()=>window.workflowUiTest.refreshes??0),0,"verified check stops polling");
  await page.clock.resume();
  console.log("Automatic A1: refresh without click; verified transport does not claim invoice authorization");
  for (const width of [1440, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${origin}/?screen=mei`);
    const activate = page.getByRole("button", {name: "Usar configuração MEI", exact: true});
    assert.equal(await activate.isDisabled(), true);
    assert.equal(await page.locator('.mei-setup input[type="text"], .mei-setup select, .mei-setup textarea').count(), 0, "simple MEI setup must not require typing technical fields");
    await page.screenshot({path:path.join(root,`shots/reports/mei-initial-${width}.png`),fullPage:true});
    assert.equal(await page.evaluate(() => window.workflowUiTest.calls), 0);
    await page.getByRole("checkbox").check();
    await activate.click();
    await page.getByRole("alert").filter({hasText: "Falha sintética"}).waitFor();
    assert.equal(await page.getByRole("checkbox").isChecked(), true);
    await page.getByText("Vou emitir comissões de um período anterior", {exact:true}).click();
    await page.getByLabel("Usar esta configuração a partir de", {exact:true}).fill("2026-10-01");
    await activate.click();
    await page.getByRole("link", {name:"Preparar nota avulsa", exact:true}).waitFor();
    assert.equal(await page.getByRole("button", {name:"Usar configuração MEI",exact:true}).count(), 0);
    const payload = JSON.parse(await page.evaluate(() => window.workflowUiTest.reviewJson));
    assert.deepEqual(payload, {version:"0",confirmActivity:"on",validFrom:"2026-10-01"});
    assert.equal(await page.getByRole("link",{name:"Preparar nota avulsa",exact:true}).getAttribute("href"), "/painel/notas/nova?empresa=test-company");
    assert.equal(await page.getByRole("link",{name:"Personalizar serviço e configurações",exact:true}).getAttribute("href"), "/painel/empresas/test-company/fiscal?modo=completo");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `MEI overflow ${width}`);
    await page.screenshot({path:path.join(root,`shots/reports/mei-${width}.png`),fullPage:true});
    await page.goto(`${origin}/?screen=mei&saved=1`);
    await page.getByText("Configuração personalizada já salva",{exact:true}).waitFor();
    assert.equal(await page.getByRole("checkbox").count(),0);
    assert.equal(await page.evaluate(() => window.workflowUiTest.calls),0,"opening an existing MEI configuration must not overwrite it");
    console.log(`MEI ${width}px: confirmation without technical fields, preserved retry/date, no overwrite or overflow`);
  }
  for (const width of [1440, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${origin}/?screen=fiscal`);
    assert.equal(await page.getByLabel("Município emissor · código IBGE", { exact: false }).inputValue(), "3550308");
    assert.equal(await page.locator('[name="nationalTaxCode"]').inputValue(), "");
    assert.equal(await page.locator('[name="issTaxation"]').inputValue(), "");
    for (const [name, value] of Object.entries({ series: "1", validFrom: "2026-01-01", evidence: "Orientação sintética", serviceMunicipality: "3550308", nationalTaxCode: "010101", description: "Serviço sintético de teste" })) {
      await page.locator(`[name="${name}"]`).fill(value);
    }
    for (const [name, value] of Object.entries({ specialRegime: "0", issTaxation: "1", issWithholding: "1", "totals.mode": "not_informed" })) {
      await page.locator(`[name="${name}"]`).selectOption(value);
    }
    await page.getByRole("button", { name: "Salvar configuração fiscal", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Falha sintética" }).waitFor();
    assert.equal(await page.locator('[name="description"]').inputValue(), "Serviço sintético de teste", "failed save must preserve entered data");
    await page.getByRole("button", { name: "Salvar configuração fiscal", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Versão sintética 1 salva" }).waitFor();
    assert.equal(await page.locator('[name="version"]').inputValue(), "1");
    assert.equal(await page.locator('[name="nationalTaxCode"]').inputValue(), "010101");
    await page.getByRole("button", { name: "Salvar configuração fiscal", exact: true }).click();
    await page.getByRole("status").filter({ hasText: "Versão sintética 2 salva" }).waitFor();
    await page.locator('[name="foreignTrade"]').check();
    await page.locator('[name="issTaxation"]').selectOption("3");
    await page.locator('[name="totals.mode"]').selectOption("percentages");
    assert.equal(await page.locator('[name="foreignTrade.amount"]').count(), 0, "a per-note foreign value must not be stored as a shared profile value");
    assert.ok(await page.locator('[name="exportResultCountry"]').isVisible());
    assert.ok(await page.locator('[name="totals.federal"]').isVisible());
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Fiscal profile overflow at ${width}`);
    await page.screenshot({ path: path.join(root, `shots/reports/fiscal-${width}.png`), fullPage: true });
    console.log(`Fiscal profile ${width}px: no inferred tax fields, preserves edits on failure/success, version advances, foreign controls, no overflow`);
  }
  for (const width of [1440, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${origin}/?screen=review`);
    assert.equal(await page.locator('#review-recipient').inputValue(), "");
    assert.equal(await page.locator('#review-competence').inputValue(), "");
    assert.equal(await page.getByRole('button', { name: 'Preparar prévia das notas' }).isDisabled(), true);
    await page.locator('#review-competence').fill('2026-10-31');
    await page.locator('#review-type').fill('Comissão sintética de teste');
    await page.locator('#review-evidence').fill('Orientação sintética de teste');
    await page.locator('#review-recipient').selectOption('reported_sellers');
    await page.locator('#review-grouping').selectOption('per_row');
    await page.locator('.review-candidates details').nth(1).locator('summary').click();
    for (const [name, value] of Object.entries({ 'address.postalCode': '000000', 'address.city': 'Synthetic city', 'address.province': 'Synthetic province', 'address.street': 'Synthetic street', 'address.number': '1', 'address.district': 'Synthetic district', foreignAmount: '2.20' })) {
      await page.locator(`[name="row-3.${name}"]`).fill(value);
    }
    await page.locator('[name="confirmRecipientRole"]').check();
    await page.getByRole('button', { name: 'Preparar prévia das notas' }).click();
    await page.getByRole('alert').filter({ hasText: 'Revisão sintética precisa' }).waitFor();
    assert.equal(await page.locator('#review-evidence').inputValue(), 'Orientação sintética de teste');
    assert.equal(await page.locator('[name="row-3.address.street"]').inputValue(), 'Synthetic street');
    await page.getByRole('button', { name: 'Preparar prévia das notas' }).click();
    await page.getByRole('status').filter({ hasText: 'Revisão sintética salva' }).waitFor();
    const payload = JSON.parse(await page.evaluate(() => window.workflowUiTest.reviewJson));
    assert.equal(payload.competenceDate, '2026-10-31');
    assert.equal(payload.confirmRecipientRole, true);
    assert.equal(payload.recipients[1].foreignAmount, '2.20');
    assert.equal(payload.recipients[1].person.address.country, 'CN');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Review overflow at ${width}`);
    await page.screenshot({ path: path.join(root, `shots/reports/review-${width}.png`), fullPage: true });
    await page.goto(`${origin}/?screen=review-confirmation`);
    assert.equal(await page.getByRole('button', { name: 'Confirmar esta revisão' }).isDisabled(), true);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Confirmar esta revisão' }).click();
    await page.getByRole('status').filter({ hasText: 'Confirmação sintética' }).waitFor();
    assert.equal(await page.evaluate(() => window.workflowUiTest.calls), 1);
    console.log(`Review ${width}px: explicit competence/role, foreign address/value, preserves entered data, gated confirmation, no overflow`);
  }
  await page.goto(`${origin}/?screen=review`);
  await page.locator('#review-recipient').selectOption('single_recipient');
  await page.locator('[name="common.kind"]').selectOption('foreign');
  for (const [name, value] of Object.entries({ document: 'SYNTHETIC-NIF', legalName: 'Synthetic common recipient', country: 'CN', 'address.postalCode': '000000', 'address.city': 'Synthetic city', 'address.province': 'Synthetic province', 'address.street': 'Synthetic street', 'address.number': '1', 'address.district': 'Synthetic district' })) {
    await page.locator(`[name="common.${name}"]`).fill(value);
  }
  assert.equal(await page.locator('[name="row-2.foreignAmount"]').inputValue(), '');
  assert.equal(await page.locator('[name="row-3.foreignAmount"]').inputValue(), '');
  await page.locator('[name="row-2.foreignAmount"]').fill('1.10');
  await page.locator('[name="row-3.foreignAmount"]').fill('2.20');
  await page.locator('#review-competence').fill('2026-10-31');
  await page.locator('#review-type').fill('Synthetic commission');
  await page.locator('#review-evidence').fill('Synthetic accounting reference');
  await page.locator('#review-grouping').selectOption('same_recipient');
  await page.locator('[name="confirmRecipientRole"]').check();
  await page.getByRole('button', { name: 'Preparar prévia das notas' }).click();
  await page.getByRole('alert').filter({ hasText: 'Revisão sintética precisa' }).waitFor();
  const commonPayload = JSON.parse(await page.evaluate(() => window.workflowUiTest.reviewJson));
  assert.equal(commonPayload.commonRecipient.address.country, 'CN');
  assert.deepEqual(commonPayload.recipients.map(row => row.foreignAmount), ['1.10', '2.20']);
  await page.locator('[name="common.kind"]').selectOption('no_nif');
  assert.equal(await page.locator('[name="common.document"]').inputValue(), '');
  await page.locator('[name="common.document"]').selectOption('1');
  await page.getByRole('button', { name: 'Preparar prévia das notas' }).click();
  await page.getByRole('status').filter({ hasText: 'Revisão sintética salva' }).waitFor();
  const withoutNif = JSON.parse(await page.evaluate(() => window.workflowUiTest.reviewJson));
  assert.equal(withoutNif.commonRecipient.kind, 'no_nif');
  assert.equal(withoutNif.commonRecipient.document, '1');
  await page.locator('[name="common.country"]').fill('BR');
  assert.equal(await page.locator('[name="row-2.foreignAmount"]').count(), 0);
  console.log('Review: explicit common foreign recipient preserves per-row currency values; country change clears stale exterior fields');
  for (const width of [1440, 1024, 820, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${origin}/?screen=standalone`);
    assert.equal(await page.locator('[name="amount"]').inputValue(), '');
    assert.equal(await page.locator('[name="competenceDate"]').inputValue(), '2026-11-11');
    await page.getByLabel('Quanto você vai faturar?', { exact: false }).fill('862,36');
    await page.screenshot({ path: path.join(root, `shots/reports/standalone-ready-${width}.png`), fullPage: true });
    await page.getByRole('button', { name: 'Revisar nota', exact: true }).click();
    await page.getByRole('dialog', { name: 'Confira sua nota' }).getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Confirmar e emitir em homologação', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Falha sintética preserva' }).waitFor();
    assert.equal(await page.locator('[name="amount"]').inputValue(), '862,36');
    await page.getByRole('button', { name: 'Confirmar e emitir em homologação', exact: true }).click();
    await page.getByRole('link', { name: 'Acompanhar operação' }).waitFor();
    const payload = JSON.parse(await page.evaluate(() => window.workflowUiTest.standaloneJson));
    assert.equal(payload.recipient.document, '11444777000161');
    assert.equal(payload.configuration.nationalTaxCode, '010101');
    assert.equal(payload.amount, '862,36');
    const requestIds = await page.evaluate(() => window.workflowUiTest.requestIds);
    assert.equal(requestIds[0], requestIds[1], 'retry after uncertain acknowledgement keeps same logical request');
    await page.getByRole('button', { name: 'Preparar outra nota' }).click();
    await page.waitForFunction(() => document.activeElement.id === 'single-amount');
    assert.equal(await page.locator('[name="amount"]').inputValue(), '');
    await page.locator('[name="amount"]').fill('1.250,50');
    await page.getByText('Alterar dados da nota', { exact: true }).click();
    await page.locator('[name="description"]').fill('Descrição sintética alterada pelo usuário');
    await page.locator('[name="single-recipient.legalName"]').fill('Tomador sintético editado');
    assert.equal(await page.locator('.standalone-recipient > strong').innerText(), 'Tomador sintético editado');
    await page.getByRole('button', { name: 'Revisar nota', exact: true }).click();
    await page.getByRole('dialog', { name: 'Confira sua nota' }).getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Confirmar e emitir em homologação', exact: true }).click();
    await page.getByRole('link', { name: 'Acompanhar operação' }).waitFor();
    const nextIds = await page.evaluate(() => window.workflowUiTest.requestIds);
    assert.notEqual(nextIds[2], nextIds[1]);
    assert.equal(await page.evaluate(() => window.workflowUiTest.templateVersion), '1');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Standalone overflow ${width}`);
    await page.screenshot({ path: path.join(root, `shots/reports/standalone-${width}.png`), fullPage: true });
    await page.goto(`${origin}/?screen=operations`);
    const uncertain = page.locator('.fiscal-operation').nth(1);
    await uncertain.locator('summary').click();
    const consultAgain = uncertain.getByRole('button', { name: 'Consultar novamente' });
    await consultAgain.waitFor();
    assert.equal(await consultAgain.count(), 1);
    assert.equal(await uncertain.getByRole('button', { name: 'Cancelar preparação' }).count(), 0);
    assert.equal(await uncertain.getByRole('button',{name:/diagnóstico|Conferir documento na SEFIN/i}).count(),0);
    await consultAgain.click();
    await uncertain.getByRole('status').filter({ hasText: 'Ação sintética resume' }).waitFor();
    const authorized=page.locator('.fiscal-operation').nth(2);
    await authorized.locator('summary').click();
    assert.equal(await authorized.getByRole('button').count(),0);
    await authorized.getByRole('link',{name:'Baixar DANFS-e',exact:true}).waitFor();
    // A denied click can race the worker's authorization. Keep real current-state errors,
    // clear old-state results on refresh, and never replay the action automatically.
    await page.evaluate(()=>{window.workflowUiTest.manageError=true;});
    const refreshesBefore=await page.evaluate(()=>window.workflowUiTest.refreshes??0);
    await uncertain.getByRole('button',{name:'Consultar novamente'}).click();
    await uncertain.getByRole('alert').filter({hasText:'Recusa sintética'}).waitFor();
    assert.ok(await page.evaluate(before=>(window.workflowUiTest.refreshes??0)>before,refreshesBefore),'denied action refreshes authoritative history');
    await page.evaluate(()=>window.workflowUiTest.updateOperation('uncertain'));
    assert.equal(await uncertain.getByRole('alert').count(),1,'unchanged status must preserve a relevant error');
    const callsAfterDenial=await page.evaluate(()=>window.workflowUiTest.calls);
    await page.evaluate(()=>window.workflowUiTest.updateOperation('authorized'));
    await uncertain.getByRole('link',{name:'Baixar XML de homologação'}).waitFor();
    assert.equal(await uncertain.getByRole('alert').count(),0,'confirmed authorization clears prior action errors');
    assert.equal(await uncertain.getByRole('status').count(),0,'confirmed authorization clears prior action notices');
    assert.equal(await uncertain.getByRole('button').count(),0);
    assert.ok(await uncertain.getByRole('link',{name:'Baixar DANFS-e',exact:true}).isVisible());
    assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),callsAfterDenial,'status refresh must not run an action');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Operations overflow ${width}`);
    await page.screenshot({ path: path.join(root, `shots/reports/operations-${width}.png`), fullPage: true });
    console.log(`Invoices ${width}px: amount-only with defaults, retry nonce, editable details, new note, consultation-only uncertainty, no overflow`);
    await page.goto(`${origin}/?screen=operations`);
    const racing=page.locator('.fiscal-operation').nth(1);
    await racing.locator('summary').click();
    await page.evaluate(()=>{window.workflowUiTest.manageError=true;window.workflowUiTest.holdManage=true;});
    await racing.getByRole('button',{name:'Consultar novamente'}).click();
    await page.waitForFunction(()=>typeof window.workflowUiTest.finishManage==='function');
    await page.evaluate(()=>window.workflowUiTest.updateOperation('authorized'));
    await racing.getByRole('link',{name:'Baixar XML de homologação'}).waitFor();
    await page.evaluate(()=>window.workflowUiTest.finishManage());
    await page.waitForFunction(()=>(window.workflowUiTest.refreshes??0)>0);
    assert.equal(await racing.getByRole('alert').count(),0,'late refusal from a previous state must not appear after authorization');
    assert.equal(await racing.getByRole('button').count(),0);
    assert.ok(await racing.getByRole('link',{name:'Baixar DANFS-e',exact:true}).isVisible());
    assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),1,'late response never retries or enqueues');
    console.log(`Invoices ${width}px: current errors remain visible; authorization removes stale notices, including late responses, without another action`);
  }
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:900});
    await page.goto(`${origin}/?screen=provider-tests`);
    assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0,'opening provider test page never sends a message');
    assert.equal(await page.getByText('Aceito pelo provedor',{exact:true}).count(),1);
    assert.equal(await page.getByText('Aceitação não confirmada',{exact:true}).count(),1);
    await page.getByLabel('Receber os testes em').selectOption('configured@example.com');
    await page.getByRole('button',{name:'Enviar um teste por provedor'}).click();
    await page.getByRole('status').filter({hasText:'Três testes sintéticos'}).waitFor();
    assert.equal(await page.evaluate(()=>window.workflowUiTest.providerTestDestination),'configured@example.com');
    assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),1);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`Provider tests overflow ${width}`);
    await page.screenshot({path:path.join(root,`shots/reports/provider-tests-${width}.png`),fullPage:true});
    for(const mode of ['missing','database']){
      await page.goto(`${origin}/?screen=provider-tests&${mode}=1`);
      assert.equal(await page.getByRole('button',{name:'Enviar um teste por provedor'}).isDisabled(),true);
      assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0,'missing credentials or migration never dispatches');
    }
    console.log(`Provider tests ${width}px: explicit single submit, trusted destination selection, independent statuses, configuration/migration gates, no overflow`);
  }
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({width,height:900});await page.goto(`${origin}/?screen=quick&partial=1`);
    const modal=page.getByRole('dialog',{name:'Revise e emita seu lote.',exact:true});
    assert.equal(await modal.locator('.review-note-row').count(),4);
    const pendingRow=modal.locator('.review-note-row[data-row="4"]');
    assert.match(await pendingRow.locator('summary').innerText(),/Precisa de atenção/);
    await pendingRow.locator('summary').click();await pendingRow.getByRole('alert').waitFor({state:'visible'});
    assert.match(await pendingRow.getByRole('alert').innerText(),/NIF.*endereço/);
    assert.match(await modal.locator('.review-note-row[data-row="5"] > summary').innerText(),/Já preparada/);
    const consent=modal.getByRole('checkbox',{name:/Revisei os valores/});
    const emit=modal.getByRole('button',{name:'Confirmar e emitir 2 notas prontas',exact:true});
    await consent.check();assert.ok(await emit.isEnabled(),'pending row does not block the two ready notes');
    await modal.getByRole('button',{name:'Atualizar prévia',exact:true}).click();
    await page.waitForFunction(()=>Boolean(window.workflowUiTest.reviewJson));
    await page.waitForFunction(()=>!document.querySelector('#quick-review-hint')?.textContent.includes('Conferindo a prévia'));
    assert.equal(await consent.isChecked(),false);assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0);
    assert.equal(await modal.locator('.review-note-row').count(),4,'pending and prepared lines survive refresh');
    await consent.check();await page.screenshot({path:path.join(root,`shots/reports/partial-${width}.png`),fullPage:true});
    await emit.click();await modal.getByRole('alert').filter({hasText:'Falha sintética preserva'}).waitFor();
    const payload=JSON.parse(await page.evaluate(()=>window.workflowUiTest.reviewJson));assert.equal(payload.recipients.length,4);
    await emit.click();await page.waitForFunction(()=>window.workflowUiTest.path==='/painel/notas/lotes/test-quick-batch');
    const ids=await page.evaluate(()=>window.workflowUiTest.requestIds);assert.equal(ids[0],ids[1]);
    assert.ok(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await page.goto(`${origin}/?screen=batch-tools`);
    const actions=page.locator('.batch-actions .btn');assert.equal(await actions.count(),2);
    assert.equal(await page.getByRole("button",{name:/Preparar entrega/}).count(),0);
    const boxes=await actions.evaluateAll(els=>els.map(el=>({height:el.getBoundingClientRect().height,radius:getComputedStyle(el).borderRadius})));
    assert.ok(boxes.every(b=>Math.abs(b.height-boxes[0].height)<1),'both batch buttons have the same height');
    assert.ok(boxes.every(b=>b.radius==='16px'));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.screenshot({path:path.join(root,`shots/reports/batch-actions-${width}.png`),fullPage:true});
    await page.goto(`${origin}/?screen=archive`);
    await page.getByRole('button',{name:'Excluir importação',exact:true}).click();
    const deletion=page.getByRole('dialog',{name:'Excluir importação salva',exact:true});
    assert.ok(await deletion.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await deletion.evaluate(async el=>{await Promise.allSettled(el.getAnimations({subtree:true}).map(animation=>animation.finished));});
    await page.screenshot({path:path.join(root,`shots/reports/archive-${width}.png`),fullPage:true});
    await deletion.getByRole('button',{name:'Manter importação',exact:true}).click();assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),0);
    await page.getByRole('button',{name:'Excluir importação',exact:true}).click();
    await deletion.getByRole('button',{name:'Excluir do histórico',exact:true}).click();await deletion.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>window.workflowUiTest.calls),1);
    await page.goto(`${origin}/?screen=archive&fail=1`);
    await page.getByRole('button',{name:'Excluir importação',exact:true}).click();
    await deletion.getByRole('button',{name:'Excluir do histórico',exact:true}).click();
    await deletion.getByRole('alert').waitFor();assert.ok(await deletion.isVisible());
    assert.equal(await page.evaluate(()=>window.workflowUiTest.refreshes??0),0,'failed deletion keeps the report and dialog');
    await deletion.getByRole('button',{name:'Manter importação',exact:true}).click();
    console.log(`Partial/archive/actions ${width}px: attention does not block valid notes; complete row partition retained; refresh/confirmation separated; retry ID stable; explicit archive and cohesive buttons`);
  }
  assert.deepEqual(errors, []);
  console.log("Reports: cancelled read stays discarded; reload clears data; missing company blocks file selection; no runtime errors");
} finally {
  await browser?.close();
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  await rm(output, { recursive: true, force: true });
}
