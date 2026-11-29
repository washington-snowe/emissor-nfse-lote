import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(import.meta.url);
const { build } = require("esbuild");
const { chromium } = require("playwright-core");
const output = await mkdtemp(path.join(tmpdir(), "rex-navigation-"));
let server, browser;
try {
  await build({ entryPoints: [path.join(root, "tests/ui/navigation-race-entry.tsx")], bundle: true, jsx: "automatic", outfile: path.join(output, "bundle.js"), tsconfig: path.join(root, "tsconfig.json"), alias: {
    "@/app/painel/importacoes/production-actions": path.join(root, "tests/ui/navigation-race-actions.ts"),
    "next/navigation": path.join(root, "tests/ui/navigation.ts"), "next/link": path.join(root, "tests/ui/link.tsx"),
  } });
  server = createServer(async (req, res) => {
    res.setHeader("Content-Type", req.url === "/bundle.js" ? "text/javascript" : "text/html; charset=utf-8");
    res.end(req.url === "/bundle.js" ? await readFile(path.join(output, "bundle.js")) : '<html lang="pt-BR"><div id="root"></div><script src="/bundle.js"></script></html>');
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/chromium", headless: true });
  const page = await browser.newPage();
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  for (const mode of ["Navegar", "Desmontar"]) {
    await page.goto(`${origin}/?screen=production`);
    await page.waitForFunction(() => typeof window.navigationRace.release === "function");
    await page.getByRole("button", { name: mode, exact: true }).click();
    await page.evaluate(() => window.navigationRace.release());
    await page.waitForTimeout(80);
    assert.equal(await page.evaluate(() => window.navigationRace.verified), 0, "late verification must never refresh a page after leaving");
    await page.goto(`${origin}/?screen=report`);
    await page.getByLabel("Relatório mensal da Shopee", { exact: true }).setInputFiles(path.join(root, "tests/fixtures/shopee-seller-monthly-v1.csv"));
    await page.waitForFunction(() => typeof window.navigationRace.release === "function");
    await page.getByRole("button", { name: mode, exact: true }).click();
    await page.evaluate(() => window.navigationRace.release());
    await page.waitForTimeout(80);
    assert.equal(await page.evaluate(() => window.workflowUiTest.path), undefined, "late save must not redirect back to the report");
  }
  await page.clock.install();
  await page.goto(origin);
  await page.getByText("Estamos conferindo o relatório.", { exact: false }).waitFor();
  await page.clock.fastForward(6100);
  assert.equal(await page.evaluate(() => window.workflowUiTest.refreshes), 2);
  await page.getByRole("button", { name: "Navegar", exact: true }).click();
  await page.clock.fastForward(6100);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  assert.equal(await page.evaluate(() => window.workflowUiTest.refreshes), 2, "timers and visibility changes must yield during navigation");
  await page.getByRole("button", { name: "Retomar", exact: true }).click();
  await page.clock.fastForward(6100);
  assert.equal(await page.evaluate(() => window.workflowUiTest.refreshes), 4, "polling resumes when navigation is over");
  await page.getByRole("button", { name: "Desmontar", exact: true }).click();
  await page.clock.fastForward(6100);
  assert.equal(await page.evaluate(() => window.workflowUiTest.refreshes), 4);
  assert.deepEqual(errors, []);
  console.log("Navigation races: late report/probe responses cannot redirect or refresh after exit; polling yields to navigation, resumes and cleans up.");
} finally {
  await browser?.close();
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  await rm(output, { recursive: true, force: true });
}
