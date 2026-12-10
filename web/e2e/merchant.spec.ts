import { test, expect } from "@playwright/test";
import { activate, listJobs, stopHeartbeat, type Shop } from "./helpers";
import { makePdf } from "./pdf";

test.afterEach(() => stopHeartbeat());

test("owner journey: sign up -> setup -> dashboard code -> app activates -> shop opens -> student prints", async ({ page, baseURL, browser }) => {
  const base = baseURL!;

  // Landing has obvious actions.
  await page.goto("/");
  await expect(page.getByRole("link", { name: /Get started/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" }).first()).toBeVisible();

  // Guarded pages bounce to sign-in.
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/signin$/);

  // Sign up (dev login because Google isn't configured).
  await page.goto("/signup");
  await expect(page.getByText("Printbox only sees files it creates")).toBeVisible();
  await page.getByRole("button", { name: /Continue as a test shop/ }).click();
  await page.waitForURL(/\/dashboard\/setup$/);

  // Setup: name + prices.
  await expect(page.getByRole("heading", { name: "Set up your shop" })).toBeVisible();
  await page.getByRole("button", { name: /Save and continue/ }).click();
  await expect(page.getByText(/Give your shop a name/)).toBeVisible();
  await page.getByLabel("Shop name").fill("Journey Xerox");
  await page.locator("#price-bwSingleP").fill("3");
  await page.getByRole("button", { name: /Save and continue/ }).click();
  await page.waitForURL(/\/dashboard$/);

  // Dashboard: all six cards.
  await expect(page.getByRole("heading", { name: "Journey Xerox", level: 1 })).toBeVisible();
  for (const h of ["Shop status", "Download Printbox for Windows", "Enter your activation code", "New computer or lost your PC?", "Stick the QR poster on your counter", "Connected computers", "Shop name and prices"]) {
    await expect(page.getByRole("heading", { name: h })).toBeVisible();
  }
  await expect(page.getByText(/Connect the Printbox app below/)).toBeVisible();
  await expect(page.getByTestId("new-computer-help")).toContainText("Disconnect the old computer");
  await expect(page.getByRole("link", { name: "Reconnect Google Drive" })).toHaveCount(0); // storage is fine, no fix card
  for (const [path, h] of [["/privacy", "Privacy Policy"], ["/terms", "Terms of Service"]]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: h })).toBeVisible();
    await expect(page.getByRole("link", { name: "Privacy Policy" })).toBeVisible(); // footer links on every public page
  }
  await page.goto("/dashboard");
  await expect(page.getByTestId("download")).toHaveAttribute("href", /^https?:\/\//);
  const codeEl = page.getByTestId("activation-code");
  await expect(codeEl).toHaveText(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
  const code = (await codeEl.textContent())!.trim();
  await expect(page.getByText(/expires in/)).toBeVisible();
  const link = (await page.getByTestId("shop-link").textContent())!.trim();
  expect(link).toMatch(new RegExp(`^${base}/s/[a-z0-9]{8}$`));

  // The code survives a reload (kept in a signed cookie, the database only has a hash).
  await page.reload();
  await expect(page.getByTestId("activation-code")).toHaveText(code);

  // The desktop app activates with the code, then heartbeats and opens the shop.
  const act = await activate(base, code, "FRONT-DESK-PC");
  expect(act.shop.publicUrl).toBe(link);
  const auth = { authorization: `Bearer ${act.apiKey}`, "content-type": "application/json" };
  const shop: Shop = { slug: act.shop.slug, key: act.apiKey, auth, cookie: "" };
  expect((await fetch(`${base}/api/merchant/shop`, { method: "PATCH", headers: auth, body: JSON.stringify({ status: "open" }) })).status).toBe(200);
  await fetch(`${base}/api/merchant/jobs`, { headers: auth });
  const hb = setInterval(() => void fetch(`${base}/api/merchant/jobs`, { headers: auth }).catch(() => {}), 3000);

  try {
    // The used code is gone; the dashboard shows the computer and the open shop.
    await page.reload();
    await expect(page.getByText("Your shop is open")).toBeVisible();
    await expect(page.getByRole("list", { name: "Connected computers" })).toContainText("FRONT-DESK-PC");
    await expect(page.getByText(/Your last code was used or has expired/)).toBeVisible();

    // Poster page: shop name, QR and prices.
    const poster = await page.context().newPage();
    await poster.goto("/dashboard/poster");
    await expect(poster.getByRole("heading", { name: "Journey Xerox" })).toBeVisible();
    await expect(poster.getByRole("img", { name: /QR code for Journey Xerox/ })).toBeVisible();
    await expect(poster.getByText("Scan to send your files")).toBeVisible();
    await expect(poster.getByText("₹3", { exact: true })).toBeVisible();
    await poster.close();

    // A student (separate browser context, no session) uploads.
    const student = await browser.newContext({ baseURL: base });
    const sp = await student.newPage();
    await sp.goto(`/s/${act.shop.slug}`);
    await expect(sp.getByRole("heading", { name: "Journey Xerox" })).toBeVisible();
    await sp.setInputFiles("#pdfs", { name: "notes.pdf", mimeType: "application/pdf", buffer: makePdf(19) });
    await expect(sp.getByText(/· 19 pages/)).toBeVisible();
    await sp.getByLabel("Copies").fill("2");
    await sp.getByLabel("Your name").fill("Priya");
    // Bottom bar shows total printed pages including copies, and no payment step exists.
    await expect(sp.getByText(/^38 pages/)).toBeVisible();
    await expect(sp.getByText("19 pages × 2 copies")).toBeVisible();
    await expect(sp.getByText(/UPI/i)).toHaveCount(0);
    await sp.getByRole("button", { name: /Send to shop/ }).click();
    await expect(sp.getByTestId("token")).toBeVisible({ timeout: 60_000 });
    await expect(sp.getByText(/pay at the counter/i)).toBeVisible();
    await sp.getByRole("button", { name: /Track status/ }).click();
    await sp.waitForURL(/\/status\//);
    await expect(sp.getByText("Pay at the counter when you collect.")).toBeVisible();
    await student.close();

    const jobs = await listJobs(base, shop);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ copies: 2, priceP: 2 * 19 * 300, status: "uploaded" });

    // Disconnecting the computer from the dashboard revokes its key.
    await page.reload();
    await page.getByRole("button", { name: "Disconnect FRONT-DESK-PC" }).click();
    await page.getByRole("button", { name: "Disconnect", exact: true }).click();
    await expect(page.getByText(/No computers yet/)).toBeVisible();
    expect((await fetch(`${base}/api/merchant/jobs`, { headers: auth })).status).toBe(401);
  } finally {
    clearInterval(hb);
  }

  // A fresh code, then sign out.
  await page.getByRole("button", { name: "Get an activation code" }).click();
  await expect(page.getByTestId("activation-code")).toHaveText(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(/\/$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/signin$/);
});

test("removed endpoints are gone and a wrong activation code is a plain 404", async ({ baseURL }) => {
  const base = baseURL!;
  for (const [method, url] of [["POST", "/api/merchant/shops"], ["POST", "/api/merchant/google/connect"], ["POST", `/api/merchant/jobs/${"0".repeat(8)}-0000-0000-0000-${"0".repeat(12)}/paid`], ["GET", "/api/google/callback"]] as const) {
    const r = await fetch(base + url, { method, headers: { "content-type": "application/json" }, body: method === "POST" ? "{}" : undefined, redirect: "manual" });
    expect(r.status, url).toBe(404);
  }
  const bad = await fetch(`${base}/api/merchant/activate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: "ZZZZ-ZZZZ" }) });
  expect(bad.status).toBe(404);
  expect(((await bad.json()) as { message: string }).message).toBe("That code isn't right. Check it on your Printbox dashboard.");
});
