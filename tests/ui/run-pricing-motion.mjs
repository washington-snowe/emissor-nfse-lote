import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(import.meta.url);
const { build } = require("esbuild"), { chromium } = require("playwright-core"), sharp = require("sharp");
const output = await mkdtemp(path.join(tmpdir(), "rex-pricing-motion-"));
let browser, server;
async function darkPixels(page, locator) {
  const rect = await locator.boundingBox();
  const buffer = await page.screenshot({ clip: { x: Math.floor(rect.x), y: Math.floor(rect.y), width: Math.ceil(rect.width), height: Math.ceil(rect.height) }, animations: "allow" });
  const { data, info } = await sharp(buffer).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let count = 0;
  for (let i = 0; i < data.length; i += info.channels) if (data[i] < 90 && data[i + 1] < 90 && data[i + 2] < 90) count++;
  return count;
}
async function sampleStretch(page) {
  await page.evaluate(() => {
    window.pricingScales = [];
    const started = performance.now();
    const frame = () => {
      const scale = Number.parseFloat(getComputedStyle(document.querySelector(".landing-cadence-indicator")).scale);
      window.pricingScales.push(Number.isFinite(scale) ? scale : 1);
      if (performance.now() - started < 500) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}
try {
  await build({ entryPoints: [path.join(root, "tests/ui/pricing-motion-entry.tsx")], bundle: true, jsx: "automatic", outfile: path.join(output, "bundle.js"), tsconfig: path.join(root, "tsconfig.json"), alias: { "next/link": path.join(root, "tests/ui/link.tsx") } });
  const resources = {
    "/bundle.js": [path.join(output, "bundle.js"), "text/javascript"],
    "/font.woff2": [path.join(root, "node_modules/@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2"), "font/woff2"],
    ...Object.fromEntries(["globals", "experience", "landing", "landing-motion"].map(name => [`/${name}.css`, [path.join(root, `src/app/${name}.css`), "text/css"]])),
  };
  server = createServer(async (req, res) => {
    const resource = resources[new URL(req.url, "http://localhost").pathname];
    res.setHeader("Content-Type", resource ? resource[1] : "text/html; charset=utf-8");
    res.end(resource ? await readFile(resource[0]) : '<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/globals.css"><link rel="stylesheet" href="/experience.css"><link rel="stylesheet" href="/landing.css"><link rel="stylesheet" href="/landing-motion.css"><style>@font-face{font-family:"Outfit Variable";src:url(/font.woff2);font-weight:100 900}</style><div id="root"></div><script src="/bundle.js"></script></html>');
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? "/usr/bin/chromium", args: ["--no-sandbox"] });
  const errors = [];
  for (const width of [1440, 1920, 390, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 }, hasTouch: width < 600, isMobile: width < 600 });
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(origin); await page.evaluate(() => document.fonts.ready);
    const monthly = page.locator(".landing-cadence label > span").first();
    const annual = page.locator(".landing-cadence label > span").last();
    const initialPlan = new URL(await page.getByRole("link", { name: "Começar agora — Start" }).getAttribute("href"), origin).searchParams.get("plano");
    const initialInk = await darkPixels(page, monthly);
    assert.ok(initialInk > 100);
    await sampleStretch(page);
    if (width < 600) await monthly.locator("..").tap(); else await monthly.locator("..").click();
    for (let i = 0; i < 8; i++) assert.ok(await darkPixels(page, monthly) > initialInk * .65, `Monthly label is obscured during transition at ${width}px, frame ${i}`);
    await page.waitForFunction(() => document.querySelector(".billing-plan-price strong").textContent === "R$ 14,90");
    await page.waitForTimeout(400);
    assert.ok(await page.evaluate(() => Math.max(...window.pricingScales) > 1.04), "The moving background should visibly stretch");
    const checkout = new URL(await page.getByRole("link", { name: "Começar agora — Start" }).getAttribute("href"), origin);
    assert.equal(checkout.searchParams.get("plano"), initialPlan);
    assert.equal(checkout.searchParams.get("ciclo"), "monthly");
    const annualInk = await darkPixels(page, annual);
    if (width < 600) await annual.locator("..").tap(); else await annual.locator("..").click();
    for (let i = 0; i < 8; i++) assert.ok(await darkPixels(page, annual) > annualInk * .65, `Annual label is obscured at ${width}px, frame ${i}`);
    await page.waitForFunction(() => document.querySelector(".billing-plan-price strong").textContent === "R$ 11,92");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    for (let i = 0; i < 6; i++) { await (i % 2 ? annual : monthly).locator("..").click(); await page.waitForTimeout(45); }
    await page.waitForFunction(() => document.querySelector(".landing-cadence input:checked").parentElement.textContent.includes("Anual"));
    await page.waitForTimeout(400);
    assert.equal(await page.locator(".billing-plan-price strong").first().textContent(), "R$ 11,92");
    console.log(`${width}px: labels stay painted in both directions, background stretches, prices/checkout/reversals remain correct`);
    await page.close();
  }
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(origin);
  await page.getByRole("radio", { name: /Anual/ }).focus();
  await sampleStretch(page);
  await page.keyboard.press("ArrowLeft");
  await page.waitForFunction(() => document.querySelector(".billing-plan-price strong").textContent === "R$ 14,90");
  await page.waitForTimeout(550);
  assert.equal(await page.evaluate(() => Math.max(...window.pricingScales)), 1, "Keyboard selection is immediate without stretching");
  await page.emulateMedia({ reducedMotion: "reduce" }); await page.reload();
  await sampleStretch(page); await page.getByRole("radio", { name: "Mensal", exact: true }).click(); await page.waitForTimeout(550);
  assert.equal(await page.evaluate(() => Math.max(...window.pricingScales)), 1);
  assert.equal(await page.locator(".billing-plan-price strong").first().textContent(), "R$ 14,90");
  await page.emulateMedia({ reducedMotion: "no-preference" }); await page.reload();
  await page.evaluate(() => { document.startViewTransition = undefined; });
  await page.getByRole("radio", { name: "Mensal", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".billing-plan-price strong").textContent === "R$ 14,90");
  assert.deepEqual(errors, []);
  console.log("Keyboard, reduced motion and browsers without View Transitions: correct selection, no runtime errors");
} finally {
  await browser?.close();
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  await rm(output, { recursive: true, force: true });
}
