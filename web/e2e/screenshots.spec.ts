import { devices, expect, test, type Browser } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { activate, newShop, stopHeartbeat } from "./helpers";
import { makePdf } from "./pdf";

/** Visual review set: every key screen on mobile (Pixel 7) and desktop (1280x800), light and dark. Saved to e2e/screenshots/ (gitignored). */
const VARIANTS = [
  { id: "mobile-light", device: devices["Pixel 7"], scheme: "light" as const },
  { id: "mobile-dark", device: devices["Pixel 7"], scheme: "dark" as const },
  { id: "desktop-light", device: { viewport: { width: 1280, height: 800 } }, scheme: "light" as const },
  { id: "desktop-dark", device: { viewport: { width: 1280, height: 800 } }, scheme: "dark" as const },
];

test.afterEach(() => stopHeartbeat());

for (const v of VARIANTS) {
  test(`screenshots ${v.id}`, async ({ browser, baseURL }) => {
    test.setTimeout(240_000);
    const dir = `e2e/screenshots/${v.id}`;
    mkdirSync(dir, { recursive: true });
    const ctx = await (browser as Browser).newContext({ ...v.device, colorScheme: v.scheme, baseURL });
    const page = await ctx.newPage();
    const shot = async (name: string, full = true) => {
      await page.waitForTimeout(450); // let entrance animations settle
      await page.screenshot({ path: `${dir}/${name}.png`, fullPage: full });
    };

    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Scan. Send.");
    await shot("01-landing");

    // Owner side: sign-up, sign-in, setup, dashboard (before and after the app connects), poster.
    await page.goto("/signup");
    await expect(page.getByRole("heading", { name: "Create your shop" })).toBeVisible();
    await shot("10-signup");
    await page.goto("/signin");
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    await shot("11-signin");
    await page.goto("/signin?error=denied");
    await expect(page.getByText(/Google sign-in was cancelled/)).toBeVisible();
    await shot("11b-signin-error", false);

    const login = await fetch(`${baseURL}/api/auth/dev-login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fresh: true }) });
    const session = /pb_session=([^;]+)/.exec(login.headers.getSetCookie().join(";"))![1];
    await ctx.addCookies([{ name: "pb_session", value: session, url: baseURL! }]);
    await page.goto("/dashboard/setup");
    await expect(page.getByRole("heading", { name: "Set up your shop" })).toBeVisible();
    await shot("12-setup");
    await page.getByLabel("Shop name").fill("Ravi Xerox & Stationery");
    await page.getByRole("button", { name: /Save and continue/ }).click();
    await page.waitForURL(/\/dashboard$/);
    await expect(page.getByTestId("activation-code")).toBeVisible();
    await shot("13-dashboard-new");
    const code = (await page.getByTestId("activation-code").textContent())!.trim();
    const act = await activate(baseURL!, code, "FRONT-DESK-PC");
    const ownerAuth = { authorization: `Bearer ${act.apiKey}`, "content-type": "application/json" };
    await fetch(`${baseURL}/api/merchant/shop`, { method: "PATCH", headers: ownerAuth, body: JSON.stringify({ status: "open" }) });
    await fetch(`${baseURL}/api/merchant/jobs`, { headers: ownerAuth });
    await page.reload();
    await expect(page.getByText("Your shop is open")).toBeVisible();
    await shot("14-dashboard-live");
    await page.goto("/dashboard/poster");
    await expect(page.getByRole("img", { name: /QR code for/ })).toBeVisible();
    await shot("15-poster");
    await page.emulateMedia({ media: "print" });
    await shot("16-poster-print-media");
    await page.emulateMedia({ media: "screen" });
    await ctx.clearCookies();

    const shop = await newShop(baseURL!, "Ravi Xerox & Stationery");
    await page.goto(`/s/${shop.slug}`);
    await expect(page.getByRole("heading", { name: "Ravi Xerox & Stationery" })).toBeVisible();
    await shot("02-shop-empty");

    // Two files: one big (resumable, held mid-upload), one small.
    const big = makePdf(24, 17 * 1024 * 1024);
    await page.setInputFiles("#pdfs", { name: "Operating Systems - Unit 3 notes.pdf", mimeType: "application/pdf", buffer: big });
    await expect(page.getByText(/· 24 pages/)).toBeVisible();
    await page.setInputFiles("#pdfs", { name: "assignment-2.pdf", mimeType: "application/pdf", buffer: makePdf(6) });
    await expect(page.getByText(/· 6 pages/)).toBeVisible();
    await page.getByRole("radio", { name: "Choose pages" }).first().click();
    await page.getByLabel("Pages to print").first().fill("1-12, 15");
    await page.getByLabel("Copies").fill("2");
    await page.getByRole("radio", { name: /Both sides/ }).check({ force: true });
    await page.getByRole("button", { name: "Staple" }).click();
    await page.getByRole("button", { name: "Urgent" }).click();
    await page.getByLabel("Your name").fill("Priya");
    await page.getByRole("button", { name: /Send to shop/ }).scrollIntoViewIfNeeded();
    await shot("03-shop-filled");

    // Hold the second chunk so the sending state stays on screen.
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let puts = 0;
    await page.route("**/api/dev-storage/upload/**", async (route) => {
      if (route.request().method() === "PUT" && ++puts === 2) await gate;
      await route.continue();
    });
    await page.getByRole("button", { name: /Send to shop/ }).click();
    await expect(page.getByRole("progressbar", { name: "Sending your files" })).toBeVisible();
    await expect.poll(async () => Number(await page.getByRole("progressbar", { name: "Sending your files" }).getAttribute("aria-valuenow"))).toBeGreaterThan(20);
    await shot("04-sending", false);
    release();

    await expect(page.getByTestId("token")).toBeVisible({ timeout: 60_000 });
    await shot("05-success", false);
    await page.getByRole("button", { name: /Track status/ }).click();
    await page.waitForURL(/\/status\//);
    await expect(page.getByRole("list", { name: "Progress" })).toContainText("Queued");
    await shot("06-status-queued");

    const jobs = (await (await fetch(`${baseURL}/api/merchant/jobs`, { headers: shop.auth })).json()) as { jobs: { jobId: string }[] };
    await fetch(`${baseURL}/api/merchant/jobs/${jobs.jobs[0].jobId}/status`, { method: "POST", headers: shop.auth, body: JSON.stringify({ status: "ready" }) });
    await expect(page.getByText(/Your prints are ready/)).toBeVisible({ timeout: 10_000 });
    await shot("07-status-ready");

    const closed = await newShop(baseURL!, "Shut Xerox", "closed");
    await page.goto(`/s/${closed.slug}`);
    await expect(page.getByText("Shop is closed right now")).toBeVisible();
    await shot("08-shop-closed");

    await page.goto("/definitely-not-a-page");
    await expect(page.getByRole("heading", { name: /can't find that page/ })).toBeVisible();
    await shot("09-404");
    await ctx.close();
  });
}
