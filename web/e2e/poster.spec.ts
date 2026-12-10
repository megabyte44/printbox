import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { PRICES } from "./helpers";

const OUT = process.env.E2E_DATA_DIR ?? "/tmp/claude-1000/pb-poster-e2e";
const NAMES = { short: "Sri Copy Hub", long: "Sri Venkateswara Xerox & Digital Printing Centre" };

function pageCount(pdf: Buffer): number {
  return (pdf.toString("latin1").match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
}

for (const [label, name] of Object.entries(NAMES)) {
  test(`poster prints on exactly one A4 page (${label} name, ${name.length} chars)`, async ({ browser, baseURL }) => {
    const login = await fetch(`${baseURL}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fresh: true }) });
    expect(login.status).toBe(200);
    const cookies = login.headers.getSetCookie().map((c) => c.split(";")[0]);
    const cookie = cookies.join("; ");
    const setup = await fetch(`${baseURL}/api/dashboard/setup`, { method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify({ name, prices: PRICES }) });
    expect(setup.status).toBe(200);

    const ctx = await browser.newContext({ viewport: { width: 1000, height: 1300 }, baseURL });
    await ctx.addCookies(cookies.map((c) => { const i = c.indexOf("="); return { name: c.slice(0, i), value: c.slice(i + 1), url: baseURL! }; }));
    const page = await ctx.newPage();
    await page.goto("/dashboard/poster");
    await expect(page.locator(".poster-sheet")).toBeVisible();
    await page.emulateMedia({ media: "print" });

    const pdf = await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true });
    expect(pageCount(pdf)).toBe(1);

    // The link must sit inside the sheet's bounds, and the sheet must be one A4 page.
    const geo = await page.evaluate(() => {
      const mm = (px: number) => (px * 25.4) / 96;
      const sheet = document.querySelector(".poster-sheet")!.getBoundingClientRect();
      const body = document.querySelector(".poster-body")!;
      const last = body.lastElementChild!.lastElementChild!.getBoundingClientRect();
      return { w: mm(sheet.width), h: mm(sheet.height), lastBottom: mm(last.bottom) };
    });
    expect(geo.w).toBeCloseTo(210, 0);
    expect(geo.h).toBeCloseTo(297, 0);
    expect(geo.lastBottom).toBeLessThanOrEqual(297);

    fs.mkdirSync(OUT, { recursive: true });
    await page.screenshot({ path: path.join(OUT, `poster-print-${label}.png`), fullPage: true });
    fs.writeFileSync(path.join(OUT, `poster-${label}.pdf`), pdf);
    await ctx.close();
  });
}
