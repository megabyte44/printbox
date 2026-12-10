#!/usr/bin/env node
// Dev-only: screenshot every preview HTML (see `just ui-shots`) in headless Chromium.
// Usage: node merchant/tools/ui-shots.mjs <dir> [--only <name>]
// Writes <dir>/png/<name>-light.png and -dark.png (1280x800), plus main-busy-min-light.png (1100x700).
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkg = path.resolve(here, '../../web/package.json');
const { chromium } = createRequire(pkg)('@playwright/test');

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const dir = path.resolve(args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--only') ?? '');
if (!args.length || !fs.existsSync(dir)) {
  console.error('usage: ui-shots.mjs <dir> [--only <name>]');
  process.exit(2);
}

const outDir = path.join(dir, 'png');
fs.mkdirSync(outDir, { recursive: true });
const names = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.html'))
  .map((f) => f.slice(0, -5))
  .filter((n) => !only || n === only)
  .sort();
if (!names.length) {
  console.error(`no matching .html files in ${dir}`);
  process.exit(1);
}

const jobs = [];
for (const name of names) {
  for (const scheme of ['light', 'dark']) {
    jobs.push({ name, scheme, file: `${name}-${scheme}`, size: { width: 1280, height: 800 } });
  }
}
if (names.includes('main-busy')) {
  jobs.push({
    name: 'main-busy',
    scheme: 'light',
    file: 'main-busy-min-light',
    size: { width: 1100, height: 700 },
  });
}

// Preview fidelity only: map the Windows system fonts the app asks for onto the files in the
// Windows font folder (WSL), so headless Chromium on Linux renders them. Never part of app CSS.
const FONT_DIR = '/mnt/c/Windows/Fonts';
const has = (f) => fs.existsSync(path.join(FONT_DIR, f));
let fontCss = '';
if (has('SegUIVar.ttf')) {
  for (const fam of ['Segoe UI Variable Text', 'Segoe UI Variable Display', 'Segoe UI Variable', 'Segoe UI']) {
    fontCss += `@font-face{font-family:"${fam}";src:url("file://${FONT_DIR}/SegUIVar.ttf");font-weight:100 900;font-style:normal}\n`;
  }
} else {
  console.warn(`warning: ${FONT_DIR}/SegUIVar.ttf not found; screenshots will use a fallback UI font`);
}
const mono = has('CascadiaMono.ttf') ? 'CascadiaMono.ttf' : has('consola.ttf') ? 'consola.ttf' : null;
if (mono) {
  fontCss += `@font-face{font-family:"Cascadia Mono";src:url("file://${FONT_DIR}/${mono}");font-weight:100 900}\n`;
} else {
  console.warn('warning: no CascadiaMono.ttf or consola.ttf found; monospace falls back');
}

const browser = await chromium.launch({ headless: true, args: ['--disable-gpu', '--use-gl=swiftshader'] });
try {
  for (const j of jobs) {
    const ctx = await browser.newContext({ viewport: j.size, colorScheme: j.scheme });
    const page = await ctx.newPage();
    await page.goto(pathToFileURL(path.join(dir, `${j.name}.html`)).href, { timeout: 60000 });
    if (fontCss) await page.addStyleTag({ content: fontCss });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(700); // let one-shot entrance animations (slidein, pop, toastin) finish
    const out = path.join(outDir, `${j.file}.png`);
    await page.screenshot({ path: out, animations: 'disabled', timeout: 60000 });
    console.log(out);
    await ctx.close();
  }
} finally {
  await browser.close();
}
