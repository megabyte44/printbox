import { expect } from "@playwright/test";

export const PRICES = { bwSingleP: 300, bwDoubleP: 250, colorSingleP: 1200, colorDoubleP: 900 };

export interface Shop {
  slug: string;
  key: string;
  auth: { authorization: string; "content-type": string };
  /** Session cookie header for the owner's dashboard. */
  cookie: string;
}

let beat: NodeJS.Timeout | undefined;
export const stopHeartbeat = () => clearInterval(beat);

const JSON_HEADERS = { "content-type": "application/json" };

/**
 * Create a shop the way a real owner does: (dev) sign-in -> setup -> activation code -> app activates -> app opens the shop.
 * Keeps heart-beating like the desktop app's polling.
 */
export async function newShop(base: string, name: string, status: "open" | "closed" = "open"): Promise<Shop> {
  const login = await fetch(`${base}/api/auth/dev-login`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ fresh: true }) });
  expect(login.status).toBe(200);
  const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const setup = await fetch(`${base}/api/dashboard/setup`, { method: "POST", headers: { ...JSON_HEADERS, cookie }, body: JSON.stringify({ name, prices: PRICES }) });
  expect(setup.status).toBe(200);
  const { code } = (await setup.json()) as { code: string };
  const act = await activate(base, code, "E2E-PC");
  const auth = { authorization: `Bearer ${act.apiKey}`, "content-type": "application/json" };
  const p = await fetch(`${base}/api/merchant/shop`, { method: "PATCH", headers: auth, body: JSON.stringify({ status }) });
  expect(p.status).toBe(200);
  const hb = () => void fetch(`${base}/api/merchant/jobs`, { headers: auth }).catch(() => {});
  hb();
  clearInterval(beat);
  beat = setInterval(hb, 3000);
  return { slug: act.shop.slug, key: act.apiKey, auth, cookie };
}

export async function activate(base: string, code: string, deviceName: string) {
  const r = await fetch(`${base}/api/merchant/activate`, { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ code, deviceName }) });
  expect(r.status).toBe(200);
  return (await r.json()) as { apiKey: string; shop: { slug: string; publicUrl: string; name: string } };
}

export async function listJobs(base: string, shop: Shop) {
  const r = await fetch(`${base}/api/merchant/jobs`, { headers: shop.auth });
  return ((await r.json()) as { jobs: { jobId: string; token: string; status: string; copies: number; duplex: boolean; priceP: number; files: { pages: number; pageRange: string | null; selectedPages: number }[] }[] }).jobs;
}
