import { expect, test } from "@playwright/test";

test("signed-out landing shows Sign in + Get started and the creator footer", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Account" });
  await expect(nav.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/signin");
  await expect(nav.getByRole("link", { name: /Get started/ })).toHaveAttribute("href", "/signup");
  await expect(nav.getByRole("link", { name: "Dashboard" })).toHaveCount(0);
  await expect(page.getByTestId("hero-cta")).toHaveAttribute("href", "/signup");

  const credit = page.getByTestId("creator-credit");
  await expect(credit).toContainText("Built by Punith");
  const site = credit.getByRole("link", { name: "punith.tech" });
  await expect(site).toHaveAttribute("href", "https://www.punith.tech");
  await expect(site).toHaveAttribute("target", "_blank");
  await expect(site).toHaveAttribute("rel", /noopener/);
  const wa = credit.getByRole("link", { name: /WhatsApp/ });
  await expect(wa).toHaveAttribute("href", /^https:\/\/wa\.me\/91\d+$/);
  await expect(wa).toHaveAttribute("target", "_blank");
});

test("signed-in merchant sees Dashboard instead of Sign in / Get started", async ({ page }) => {
  const r = await page.request.post("/api/auth/dev-login", { data: { fresh: true } });
  expect(r.status()).toBe(200);
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Account" });
  await expect(nav.getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/dashboard");
  await expect(nav.getByRole("link", { name: "Sign in" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: /Get started/ })).toHaveCount(0);
  for (const id of ["hero-cta", "steps-cta", "final-cta"]) await expect(page.getByTestId(id)).toHaveAttribute("href", "/dashboard");
});

test("legal pages carry the creator credit", async ({ page }) => {
  await page.goto("/privacy");
  await expect(page.getByTestId("creator-credit").getByRole("link", { name: "punith.tech" })).toHaveAttribute("href", "https://www.punith.tech");
});
