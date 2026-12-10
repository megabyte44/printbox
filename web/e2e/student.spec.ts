import { test, expect, type Page } from "@playwright/test";
import { listJobs, newShop, stopHeartbeat } from "./helpers";
import { makePdf } from "./pdf";

test.afterEach(() => stopHeartbeat());

const pdfFile = (name: string, buf: Buffer) => ({ name, mimeType: "application/pdf", buffer: buf });

async function fillAndSubmit(page: Page, name: string) {
  await page.getByLabel("Your name").fill(name);
  await page.getByRole("button", { name: /Send to shop/ }).click();
  // Success moment: giant token, then on to the live status page.
  await expect(page.getByTestId("token")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: /Track status/ }).click();
}

test("student happy path: upload, price, submit, live status", async ({ page, baseURL }) => {
  const shop = await newShop(baseURL!, "E2E Xerox");
  await page.goto(`/s/${shop.slug}`);
  await expect(page.getByRole("heading", { name: "E2E Xerox" })).toBeVisible();
  await expect(page.getByText("Open", { exact: true })).toBeVisible();

  await page.setInputFiles("#pdfs", pdfFile("notes.pdf", makePdf(5)));
  await expect(page.getByText("notes.pdf")).toBeVisible();
  await expect(page.getByText(/· 5 pages/)).toBeVisible();
  // 5 pages x 1 copy x 3.00 = 15.00
  await expect(page.getByTestId("total")).toContainText("15");
  await expect(page.getByText("5 pages will print")).toBeVisible();

  await page.getByLabel("Copies").fill("2");
  await page.getByRole("radio", { name: /Both sides/ }).check({ force: true });
  await page.getByRole("radio", { name: "Choose pages" }).click();
  await page.getByLabel(/Pages to print/).fill("9");
  await expect(page.getByRole("alert").filter({ hasText: "Pages go from 1 to 5" })).toBeVisible();
  await page.getByLabel(/Pages to print/).fill("1-3,5");
  await expect(page.getByText("4 of 5 pages will print")).toBeVisible();
  // 2 copies x 4 pages x 2.50 = 20.00
  await expect(page.getByTestId("total")).toContainText("20");
  await page.getByLabel(/Note to the shop/).fill("staple please");
  await page.getByRole("button", { name: "Staple" }).click();
  await page.getByLabel("Your name").fill("Priya");
  await page.getByRole("button", { name: /Send to shop/ }).click();

  // Success moment, then track.
  await expect(page.getByTestId("token")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("token")).toHaveText(/^[A-Z]-\d+$/);
  await page.getByRole("button", { name: /Track status/ }).click();

  await page.waitForURL(/\/status\/[0-9a-f]{32}$/);
  const token = page.getByLabel(/^Token [A-Z]-\d+$/);
  await expect(token).toBeVisible();
  await expect(page.getByRole("list", { name: "Progress" })).toContainText("Queued");

  // Server agrees with what the browser sent.
  const jobs = await listJobs(baseURL!, shop);
  expect(jobs).toHaveLength(1);
  expect(jobs[0]).toMatchObject({ copies: 2, duplex: true, priceP: 2000, status: "uploaded" });
  expect(jobs[0].files[0]).toMatchObject({ pages: 5, pageRange: "1-3,5", selectedPages: 4 });
  await expect(token).toHaveAttribute("aria-label", `Token ${jobs[0].token}`);

  // Merchant flips to ready; status page must follow within ~10 s.
  const r = await fetch(`${baseURL}/api/merchant/jobs/${jobs[0].jobId}/status`, { method: "POST", headers: shop.auth, body: JSON.stringify({ status: "ready" }) });
  expect(r.status).toBe(200);
  await expect(page.getByText(/Your prints are ready/)).toBeVisible({ timeout: 10_000 });
  await expect(page).toHaveTitle(/Ready/);

  // The order is remembered on this phone and listed on another status page.
  const other = await page.context().newPage();
  await other.goto("/status/" + "0".repeat(32));
  await expect(other.getByRole("heading", { name: /can't find this order/i })).toBeVisible();
  await expect(other.getByRole("heading", { name: "My orders on this phone" })).toBeVisible();
  await expect(other.getByRole("link", { name: new RegExp(jobs[0].token) })).toBeVisible();
});

test("closed shop shows blocked message", async ({ page, baseURL }) => {
  const shop = await newShop(baseURL!, "Shut Shop", "closed");
  await page.goto(`/s/${shop.slug}`);
  await expect(page.getByRole("heading", { name: "Shut Shop" })).toBeVisible();
  await expect(page.getByText("Closed", { exact: true })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: /closed right now/ })).toBeVisible();
  await expect(page.locator("#pdfs")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Send to shop/ })).toHaveCount(0);
  await expect(page.getByText("Price list")).toBeVisible();
});

test("non-PDF is rejected", async ({ page, baseURL }) => {
  const shop = await newShop(baseURL!, "PDF Only");
  await page.goto(`/s/${shop.slug}`);
  await expect(page.getByRole("heading", { name: "PDF Only" })).toBeVisible();
  await page.setInputFiles("#pdfs", { name: "evil.pdf", mimeType: "application/pdf", buffer: Buffer.from("hello, not a pdf") });
  await expect(page.getByRole("alert").filter({ hasText: "isn't a PDF" })).toBeVisible();
  await page.getByLabel("Your name").fill("X");
  await expect(page.getByRole("button", { name: /Send to shop/ })).toBeDisabled();
});

test("upload resumes after a failed chunk request", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const shop = await newShop(baseURL!, "Resume Shop");
  const big = makePdf(2, 9 * 1024 * 1024); // > 8 MiB => 2 chunks
  expect(big.length).toBeGreaterThan(8 * 1024 * 1024);
  const puts: string[] = [];
  let aborted = 0;
  await page.route("**/api/dev-storage/upload/**", async (route) => {
    const req = route.request();
    if (req.method() !== "PUT") return route.continue();
    const cr = req.headers()["content-range"];
    puts.push(cr);
    // Fail the final data chunk once (first PUT is chunk 1, second is chunk 2).
    if (aborted === 0 && puts.length === 2) {
      aborted++;
      return route.abort("connectionreset");
    }
    return route.continue();
  });
  await page.goto(`/s/${shop.slug}`);
  await expect(page.getByRole("heading", { name: "Resume Shop" })).toBeVisible();
  await page.setInputFiles("#pdfs", pdfFile("big.pdf", big));
  await expect(page.getByText(/· 2 pages/)).toBeVisible();
  await fillAndSubmit(page, "Resumer");
  await page.waitForURL(/\/status\/[0-9a-f]{32}$/, { timeout: 60_000 });
  expect(aborted).toBe(1);
  // chunk1, chunk2 (aborted), status query, chunk2 retry (or the query already says complete)
  expect(puts.some((c) => c.startsWith("bytes */"))).toBe(true);
  const jobs = await listJobs(baseURL!, shop);
  expect(jobs).toHaveLength(1);
  // The stored file is byte-identical.
  const a = await fetch(`${baseURL}/api/merchant/jobs/${jobs[0].jobId}/files/${(await (await fetch(`${baseURL}/api/merchant/jobs`, { headers: shop.auth })).json() as { jobs: { files: { fileId: string }[] }[] }).jobs[0].files[0].fileId}/access`, { headers: shop.auth });
  const acc = (await a.json()) as { url: string; authorization: string };
  const dl = Buffer.from(await (await fetch(acc.url, { headers: { authorization: acc.authorization } })).arrayBuffer());
  expect(dl.equals(big)).toBe(true);
});
