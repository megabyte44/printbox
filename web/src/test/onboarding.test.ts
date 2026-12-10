import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { eq } from "drizzle-orm";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { sha256Hex, signToken } from "@/lib/crypto";
import { getDb, schema } from "@/lib/db";
import { createActivationCode } from "@/lib/server/activation";
import { authenticateKey, effectiveStatus, shopOnline } from "@/lib/server/shops";
import { verifyIdToken } from "@/lib/server/google";

import { POST as activate } from "@/app/api/merchant/activate/route";
import { POST as mLogout } from "@/app/api/merchant/logout/route";
import { GET as mShop, PATCH as mPatch } from "@/app/api/merchant/shop/route";
import { GET as mJobs } from "@/app/api/merchant/jobs/route";
import { POST as devLogin } from "@/app/api/auth/dev-login/route";
import { POST as authLogout } from "@/app/api/auth/logout/route";
import { GET as gStart } from "@/app/api/auth/google/start/route";
import { GET as gCallback } from "@/app/api/auth/google/callback/route";
import { POST as dSetup } from "@/app/api/dashboard/setup/route";
import { PATCH as dShop } from "@/app/api/dashboard/shop/route";
import { POST as dCode } from "@/app/api/dashboard/code/route";
import { POST as dRevoke } from "@/app/api/dashboard/devices/[id]/revoke/route";

vi.mock("@/lib/server/google", async (orig) => {
  const real = await orig<typeof import("@/lib/server/google")>();
  return { ...real, exchangeCode: vi.fn(), createDriveFolder: vi.fn(async () => "folder-1") };
});
import * as google from "@/lib/server/google";

const BASE = "http://localhost:3000";
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call(handler: (r: Request, c: never) => Promise<Response>, method: string, url: string, opts: { body?: unknown; headers?: Record<string, string>; params?: Record<string, string> } = {}) {
  const init: RequestInit = { method, headers: { ...(opts.headers ?? {}) }, redirect: "manual" };
  if (opts.body !== undefined) {
    init.body = JSON.stringify(opts.body);
    (init.headers as Record<string, string>)["content-type"] = "application/json";
  }
  const res = await handler(new Request(`${BASE}${url}`, init), { params: Promise.resolve(opts.params ?? {}) } as never);
  const text = await res.text();
  let body: Json = {};
  try { body = JSON.parse(text); } catch { /* not json */ }
  return { res, status: res.status, body, text };
}

const setCookies = (r: Response) => r.headers.getSetCookie().map((c) => c.split(";")[0]);
const cookieHeader = (r: Response) => ({ cookie: setCookies(r).filter((c) => !/=$/.test(c)).join("; ") });
const bearer = (k: string) => ({ authorization: `Bearer ${k}` });

beforeAll(() => {
  process.env.PUBLIC_BASE_URL = BASE;
  process.env.STORAGE_DRIVER = "local";
  process.env.LOCAL_STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pb-onb-"));
  process.env.TOKEN_ENC_KEY = Buffer.alloc(32, 9).toString("base64");
  delete process.env.DATABASE_URL;
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
});

const PRICES = { bwSingleP: 250, bwDoubleP: 200, colorSingleP: 1100, colorDoubleP: 900 };

describe("dev login -> setup -> dashboard -> activation", () => {
  let session: Record<string, string> = {};
  let code = "";
  let apiKey = "";
  let shopId = "";

  it("dev login works without Google configured and sets an httpOnly session cookie", async () => {
    const r = await call(devLogin, "POST", "/api/auth/dev-login");
    expect(r.status).toBe(200);
    expect(r.body.next).toBe("/dashboard/setup");
    const sc = r.res.headers.get("set-cookie")!;
    expect(sc).toMatch(/^pb_session=/);
    expect(sc).toMatch(/HttpOnly/i);
    expect(sc).toMatch(/SameSite=Lax/i);
    session = cookieHeader(r.res);
    const again = await call(devLogin, "POST", "/api/auth/dev-login");
    const db = await getDb();
    expect((await db.select().from(schema.shop).where(eq(schema.shop.googleSub, "dev-login")))).toHaveLength(1);
    expect(again.status).toBe(200);
  });

  it("dev login can mint an isolated fresh shop for tests", async () => {
    const r = await call(devLogin, "POST", "/api/auth/dev-login", { body: { fresh: true } });
    expect(r.status).toBe(200);
    expect(cookieHeader(r.res).cookie).not.toBe(session.cookie);
  });

  it("dev login is refused once Google is configured, and cross-site posts are refused", async () => {
    process.env.GOOGLE_CLIENT_ID = "client-id";
    expect((await call(devLogin, "POST", "/api/auth/dev-login")).status).toBe(404);
    delete process.env.GOOGLE_CLIENT_ID;
    expect((await call(devLogin, "POST", "/api/auth/dev-login", { headers: { origin: "https://evil.example" } })).status).toBe(401);
  });

  it("dashboard routes require the session", async () => {
    for (const [h, m, u] of [[dSetup, "POST", "/api/dashboard/setup"], [dShop, "PATCH", "/api/dashboard/shop"], [dCode, "POST", "/api/dashboard/code"]] as const) {
      expect((await call(h, m, u, { body: {} })).status).toBe(401);
    }
    expect((await call(dCode, "POST", "/api/dashboard/code", { headers: { cookie: "pb_session=garbage" } })).status).toBe(401);
    expect((await call(dCode, "POST", "/api/dashboard/code", { headers: { ...session, origin: "https://evil.example" } })).status).toBe(401);
  });

  it("setup validates, saves name + prices, completes setup and returns an activation code", async () => {
    expect((await call(dSetup, "POST", "/api/dashboard/setup", { headers: session, body: { name: "", prices: PRICES } })).status).toBe(400);
    expect((await call(dSetup, "POST", "/api/dashboard/setup", { headers: session, body: { name: "Ravi", prices: { ...PRICES, bwSingleP: -1 } } })).status).toBe(400);
    const r = await call(dSetup, "POST", "/api/dashboard/setup", { headers: session, body: { name: "Ravi Xerox", prices: PRICES } });
    expect(r.status).toBe(200);
    expect(r.body.code).toMatch(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
    expect(setCookies(r.res).some((c) => c.startsWith("pb_code="))).toBe(true);
    code = r.body.code;

    const db = await getDb();
    const [s] = await db.select().from(schema.shop).where(eq(schema.shop.googleSub, "dev-login"));
    shopId = s.id;
    expect(s).toMatchObject({ name: "Ravi Xerox", setupComplete: true, priceBwSingleP: 250, priceColorDoubleP: 900 });
    // only the hash is stored
    const rows = await db.select().from(schema.activationCode).where(eq(schema.activationCode.shopId, shopId));
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(code.replace("-", ""));
    expect(rows[0].codeHash).toBe(sha256Hex(code.replace("-", "")));
  });

  it("dashboard can edit name and prices", async () => {
    const r = await call(dShop, "PATCH", "/api/dashboard/shop", { headers: session, body: { name: "Ravi Xerox & Co", prices: { ...PRICES, bwSingleP: 300 } } });
    expect(r.body).toMatchObject({ ok: true, name: "Ravi Xerox & Co", prices: { bwSingleP: 300, bwDoubleP: 200 } });
  });

  it("activation: wrong, malformed codes", async () => {
    const wrong = await call(activate, "POST", "/api/merchant/activate", { body: { code: "ZZZZ-ZZZZ", deviceName: "PC" } });
    expect(wrong.status).toBe(404);
    expect(wrong.body.error).toBe("not_found");
    expect(wrong.body.message).toBe("That code isn't right. Check it on your Printbox dashboard.");
    expect((await call(activate, "POST", "/api/merchant/activate", { body: { code: "123" } })).status).toBe(400);
    expect((await call(activate, "POST", "/api/merchant/activate", { body: { code: "0000-0000" } })).status).toBe(400);
    expect((await call(activate, "POST", "/api/merchant/activate", { body: {} })).status).toBe(400);
  });

  it("activation happy path: lowercase/spaced code, key + spec'd shop shape, device row", async () => {
    const typed = code.toLowerCase().replace("-", "  ");
    const r = await call(activate, "POST", "/api/merchant/activate", { body: { code: typed, deviceName: "SHOP-PC" } });
    expect(r.status).toBe(200);
    expect(r.body.apiKey).toMatch(/^pq_[0-9a-f]{40}$/);
    expect(r.body.shop).toEqual({
      shopId, name: "Ravi Xerox & Co", slug: expect.stringMatching(/^[a-z0-9]{8}$/), publicUrl: expect.stringContaining("/s/"),
      prices: { bwSingleP: 300, bwDoubleP: 200, colorSingleP: 1100, colorDoubleP: 900 },
      status: "closed", storageDriver: "local", googleConnected: false, storage: { status: "ok", message: null, fixUrl: null },
      dashboardUrl: `${BASE}/dashboard`, posterUrl: `${BASE}/dashboard/poster`,
    });
    apiKey = r.body.apiKey;
    const db = await getDb();
    const devs = await db.select().from(schema.device).where(eq(schema.device.shopId, shopId));
    expect(devs).toHaveLength(1);
    expect(devs[0]).toMatchObject({ name: "SHOP-PC", apiKeyHash: sha256Hex(apiKey), revokedAt: null });
    const [row] = await db.select().from(schema.activationCode).where(eq(schema.activationCode.shopId, shopId));
    expect(row.usedAt).toBeInstanceOf(Date);
    expect(row.usedByDeviceId).toBe(devs[0].id);
  });

  it("a used code gives the same 404 as a wrong one", async () => {
    const r = await call(activate, "POST", "/api/merchant/activate", { body: { code, deviceName: "OTHER" } });
    expect(r.status).toBe(404);
    expect(r.body.message).toBe("That code isn't right. Check it on your Printbox dashboard.");
    const db = await getDb();
    expect(await db.select().from(schema.device).where(eq(schema.device.shopId, shopId))).toHaveLength(1);
  });

  it("an expired code gives the same 404", async () => {
    const db = await getDb();
    const { code: c } = await createActivationCode(db, shopId, new Date(Date.now() - 25 * 3_600_000));
    const r = await call(activate, "POST", "/api/merchant/activate", { body: { code: c } });
    expect(r.status).toBe(404);
    expect(r.body.message).toBe("That code isn't right. Check it on your Printbox dashboard.");
  });

  it("a new code invalidates older unused codes (via the dashboard)", async () => {
    const a = await call(dCode, "POST", "/api/dashboard/code", { headers: session });
    const b = await call(dCode, "POST", "/api/dashboard/code", { headers: session });
    expect(a.body.code).not.toBe(b.body.code);
    expect((await call(activate, "POST", "/api/merchant/activate", { body: { code: a.body.code } })).status).toBe(404);
    const ok = await call(activate, "POST", "/api/merchant/activate", { body: { code: b.body.code, deviceName: "Second PC" } });
    expect(ok.status).toBe(200);
  });

  it("two simultaneous redemptions of one code: exactly one wins", async () => {
    const db = await getDb();
    const { code: c } = await createActivationCode(db, shopId);
    const rs = await Promise.all([1, 2, 3].map(() => call(activate, "POST", "/api/merchant/activate", { body: { code: c } })));
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 404)).toHaveLength(2);
  });

  it("device key authenticates; heartbeat updates device (not shop) last seen; app can patch status", async () => {
    expect((await call(mShop, "GET", "/api/merchant/shop", { headers: bearer(apiKey) })).status).toBe(200);
    const db = await getDb();
    let [d] = await db.select().from(schema.device).where(eq(schema.device.apiKeyHash, sha256Hex(apiKey)));
    expect(d.lastSeenAt).toBeNull(); // only the jobs poll is a heartbeat
    expect((await call(mJobs, "GET", "/api/merchant/jobs", { headers: bearer(apiKey) })).status).toBe(200);
    [d] = await db.select().from(schema.device).where(eq(schema.device.apiKeyHash, sha256Hex(apiKey)));
    expect(d.lastSeenAt).toBeInstanceOf(Date);
    const [s] = await db.select().from(schema.shop).where(eq(schema.shop.id, shopId));
    expect(effectiveStatus(s)).toBe("closed"); // owner switch still closed
    const p = await call(mPatch, "PATCH", "/api/merchant/shop", { headers: bearer(apiKey), body: { status: "open" } });
    expect(p.body.status).toBe("open");
    const [s2] = await db.select().from(schema.shop).where(eq(schema.shop.id, shopId));
    expect(effectiveStatus(s2)).toBe("open");
    expect(await shopOnline(db, shopId)).toBe(true);
    const later = new Date(Date.now() + 200_000);
    expect(await shopOnline(db, shopId, later)).toBe(false);
    expect(s2.lastSeenAt).toBeNull(); // the heartbeat no longer writes the hot shop row
    expect(effectiveStatus(s2)).toBe("open"); // offline does not close the shop
  });

  it("revoking a device from the dashboard makes its key 401", async () => {
    const db = await getDb();
    const [d] = await db.select().from(schema.device).where(eq(schema.device.apiKeyHash, sha256Hex(apiKey)));
    expect((await call(dRevoke, "POST", "/x", { params: { id: d.id } })).status).toBe(401);
    expect((await call(dRevoke, "POST", "/x", { headers: session, params: { id: "not-a-uuid" } })).status).toBe(404);
    expect((await call(dRevoke, "POST", "/x", { headers: session, params: { id: d.id } })).status).toBe(200);
    expect((await call(mShop, "GET", "/api/merchant/shop", { headers: bearer(apiKey) })).status).toBe(401);
    expect((await call(mJobs, "GET", "/api/merchant/jobs", { headers: bearer(apiKey) })).status).toBe(401);
    expect((await call(dRevoke, "POST", "/x", { headers: session, params: { id: d.id } })).status).toBe(404); // already revoked
  });

  it("another shop's device cannot be revoked", async () => {
    const db = await getDb();
    const { createShop } = await import("@/lib/server/accounts");
    const other = await createShop(db, { name: "Other", googleSub: "other-sub", googleEmail: null });
    const { code: c } = await createActivationCode(db, other.id);
    const k = (await call(activate, "POST", "/api/merchant/activate", { body: { code: c } })).body.apiKey as string;
    const [d] = await db.select().from(schema.device).where(eq(schema.device.apiKeyHash, sha256Hex(k)));
    expect((await call(dRevoke, "POST", "/x", { headers: session, params: { id: d.id } })).status).toBe(404);
    expect((await call(mShop, "GET", "/api/merchant/shop", { headers: bearer(k) })).status).toBe(200);
  });

  it("app logout revokes its own key and closes the shop", async () => {
    const db = await getDb();
    const { code: c } = await createActivationCode(db, shopId);
    const k = (await call(activate, "POST", "/api/merchant/activate", { body: { code: c, deviceName: "Logout PC" } })).body.apiKey as string;
    await call(mPatch, "PATCH", "/api/merchant/shop", { headers: bearer(k), body: { status: "open" } });
    expect((await call(mLogout, "POST", "/api/merchant/logout")).status).toBe(401);
    const r = await call(mLogout, "POST", "/api/merchant/logout", { headers: bearer(k) });
    expect(r.body).toEqual({ ok: true });
    expect((await call(mShop, "GET", "/api/merchant/shop", { headers: bearer(k) })).status).toBe(401);
    const [s] = await db.select().from(schema.shop).where(eq(schema.shop.id, shopId));
    expect(s.status).toBe("closed");
  });

  it("website sign-out clears the cookies", async () => {
    const r = await call(authLogout, "POST", "/api/auth/logout");
    const sc = r.res.headers.getSetCookie();
    expect(sc.some((c) => /^pb_session=;/.test(c) && /Max-Age=0/.test(c))).toBe(true);
  });

  it("removed endpoints no longer exist", () => {
    const root = path.join(process.cwd(), "src/app/api");
    for (const gone of ["merchant/shops", "merchant/google/connect", "merchant/jobs/[jobId]/paid", "google/callback"]) {
      expect(fs.existsSync(path.join(root, gone, "route.ts")), gone).toBe(false);
    }
    expect(fs.existsSync(path.join(root, "auth/google/callback/route.ts"))).toBe(true);
  });
});

describe("migration 0002 keeps existing shops working", () => {
  it("turns shop.api_key_hash into a device row, marks shops set up, and the old key still authenticates", async () => {
    const dir = path.join(process.cwd(), "drizzle");
    const run = async (db: PGlite, file: string) => {
      for (const stmt of fs.readFileSync(path.join(dir, file), "utf8").split("--> statement-breakpoint")) if (stmt.trim()) await db.exec(stmt);
    };
    const client = new PGlite();
    await run(client, "0000_tan_human_cannonball.sql");
    await run(client, "0001_conscious_omega_sentinel.sql");
    const oldKey = `pq_${"ab".repeat(20)}`;
    await client.query(`insert into shop (name, slug, api_key_hash, last_seen_at) values ('Legacy', 'legacy01', $1, now())`, [sha256Hex(oldKey)]);
    await run(client, "0002_merchant_onboarding_v2.sql");
    await run(client, "0003_production_hardening.sql"); // upgrade path: 0003 adds storage health columns with safe defaults

    const db = drizzle(client, { schema }) as unknown as Parameters<typeof authenticateKey>[0];
    const devs = await db.select().from(schema.device);
    expect(devs).toHaveLength(1);
    expect(devs[0]).toMatchObject({ name: "Migrated", apiKeyHash: sha256Hex(oldKey), revokedAt: null });
    const a = await authenticateKey(db, `Bearer ${oldKey}`);
    expect(a?.shop.slug).toBe("legacy01");
    expect(a?.shop.setupComplete).toBe(true);
    expect(await authenticateKey(db, `Bearer pq_${"cd".repeat(20)}`)).toBeNull();
  });
});

describe("Google sign-in", () => {
  const verify = vi.spyOn(google, "verifyIdToken");
  const exchange = vi.mocked(google.exchangeCode);

  function enable() {
    process.env.GOOGLE_CLIENT_ID = "client-id.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "secret";
  }

  async function start(mode: string, headers: Record<string, string> = {}) {
    enable();
    const r = await call(gStart, "GET", `/api/auth/google/start?mode=${mode}`, { headers });
    const loc = new URL(r.res.headers.get("location")!);
    return { r, loc, oauthCookie: setCookies(r.res).find((c) => c.startsWith("pb_oauth="))! };
  }

  it("start redirects to Google with PKCE, nonce, signed state and the right scopes", async () => {
    const { r, loc, oauthCookie } = await start("signup");
    expect(r.status).toBe(302);
    expect(loc.origin + loc.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    const q = loc.searchParams;
    expect(q.get("scope")?.split(" ").sort()).toEqual(["email", "https://www.googleapis.com/auth/drive.file", "openid", "profile"]);
    expect(q.get("redirect_uri")).toBe(`${BASE}/api/auth/google/callback`);
    expect(q.get("access_type")).toBe("offline");
    expect(q.get("prompt")).toBe("consent");
    expect(q.get("code_challenge_method")).toBe("S256");
    expect(q.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(q.get("nonce")).toBeTruthy();
    expect(q.get("state")).toContain(".");
    expect(r.res.headers.get("set-cookie")).toMatch(/pb_oauth=.*HttpOnly/);
    expect(oauthCookie).toBeTruthy();
  });

  it("start without Google configured sends the user back with an error", async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    const r = await call(gStart, "GET", "/api/auth/google/start?mode=signin");
    expect(r.res.headers.get("location")).toBe(`${BASE}/signin?error=not_configured`);
  });

  async function finishWith(sub: string, refreshToken: string | undefined, mode = "signup") {
    const { loc, oauthCookie } = await start(mode);
    exchange.mockResolvedValueOnce({ accessToken: "at", refreshToken, idToken: "id" });
    verify.mockResolvedValueOnce({ sub, email: `${sub}@example.com`, name: "Asha Rao" });
    const state = loc.searchParams.get("state")!;
    const r = await call(gCallback, "GET", `/api/auth/google/callback?code=abc&state=${encodeURIComponent(state)}`, { headers: { cookie: oauthCookie } });
    return { r, loc, state, oauthCookie };
  }

  it("callback creates a shop, stores the encrypted refresh token + Drive folder, sets the session, goes to setup", async () => {
    const { r } = await finishWith("g-sub-1", "refresh-1");
    expect(r.status).toBe(302);
    expect(r.res.headers.get("location")).toBe(`${BASE}/dashboard/setup`);
    expect(setCookies(r.res).some((c) => c.startsWith("pb_session="))).toBe(true);
    expect(exchange).toHaveBeenLastCalledWith("abc", expect.stringMatching(/^[A-Za-z0-9_-]{43}$/));
    const db = await getDb();
    const [s] = await db.select().from(schema.shop).where(eq(schema.shop.googleSub, "g-sub-1"));
    expect(s).toMatchObject({ googleEmail: "g-sub-1@example.com", setupComplete: false, driveFolderId: "folder-1" });
    expect(s.googleRefreshTokenEnc).toBeTruthy();
    expect(s.googleRefreshTokenEnc).not.toContain("refresh-1");
    const { decrypt } = await import("@/lib/crypto");
    expect(decrypt(s.googleRefreshTokenEnc!)).toBe("refresh-1");
  });

  it("signing in again finds the same shop and goes to the dashboard once set up", async () => {
    const db = await getDb();
    await db.update(schema.shop).set({ setupComplete: true }).where(eq(schema.shop.googleSub, "g-sub-1"));
    const { r } = await finishWith("g-sub-1", undefined, "signin");
    expect(r.res.headers.get("location")).toBe(`${BASE}/dashboard`);
    expect(await db.select().from(schema.shop).where(eq(schema.shop.googleSub, "g-sub-1"))).toHaveLength(1);
  });

  it("a new Google account that skipped offline consent is sent back through consent; sign-up reports an error", async () => {
    const a = await finishWith("g-sub-2", undefined, "signin");
    expect(a.r.res.headers.get("location")).toBe(`${BASE}/api/auth/google/start?mode=signup`);
    expect(setCookies(a.r.res).some((c) => c.startsWith("pb_session=") && !c.endsWith("="))).toBe(false);
    const b = await finishWith("g-sub-3", undefined, "signup");
    expect(b.r.res.headers.get("location")).toBe(`${BASE}/signup?error=no_offline`);
  });

  it("rejects a tampered state, a state/cookie mismatch, a denied consent and a failed verification", async () => {
    const one = await start("signup");
    const two = await start("signup");
    const cb = (state: string, cookie: string, extra = "code=abc") => call(gCallback, "GET", `/api/auth/google/callback?${extra}&state=${encodeURIComponent(state)}`, { headers: { cookie } });
    const tampered = one.loc.searchParams.get("state")!.replace(/.$/, (c) => (c === "A" ? "B" : "A"));
    expect((await cb(tampered, one.oauthCookie)).res.headers.get("location")).toBe(`${BASE}/signup?error=expired`);
    expect((await cb(one.loc.searchParams.get("state")!, two.oauthCookie)).res.headers.get("location")).toBe(`${BASE}/signup?error=expired`);
    expect((await cb(one.loc.searchParams.get("state")!, "")).res.headers.get("location")).toBe(`${BASE}/signup?error=expired`);
    expect((await cb(one.loc.searchParams.get("state")!, one.oauthCookie, "error=access_denied")).res.headers.get("location")).toBe(`${BASE}/signup?error=denied`);
    exchange.mockResolvedValueOnce({ accessToken: "at", refreshToken: "r", idToken: "id" });
    verify.mockRejectedValueOnce(new Error("bad signature"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await cb(one.loc.searchParams.get("state")!, one.oauthCookie)).res.headers.get("location")).toBe(`${BASE}/signup?error=failed`);
    err.mockRestore();
  });

  it("verifyIdToken checks signature, issuer, audience, expiry and nonce", async () => {
    verify.mockRestore();
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const jwk = { ...(await exportJWK(publicKey)), alg: "RS256", kid: "k1" };
    const keys = createLocalJWKSet({ keys: [jwk] });
    const mint = (claims: Record<string, unknown>, o: { iss?: string; aud?: string; exp?: string } = {}) =>
      new SignJWT({ nonce: "n1", email: "a@example.com", name: "Asha", ...claims })
        .setProtectedHeader({ alg: "RS256", kid: "k1" })
        .setSubject("sub-1").setIssuer(o.iss ?? "https://accounts.google.com").setAudience(o.aud ?? "cid")
        .setIssuedAt().setExpirationTime(o.exp ?? "5m").sign(privateKey);
    const ok = { nonce: "n1", clientId: "cid", keys };
    expect(await verifyIdToken(await mint({}), ok)).toEqual({ sub: "sub-1", email: "a@example.com", name: "Asha" });
    expect((await verifyIdToken(await mint({}, { iss: "accounts.google.com" }), ok)).sub).toBe("sub-1");
    await expect(verifyIdToken(await mint({}, { aud: "other" }), ok)).rejects.toThrow();
    await expect(verifyIdToken(await mint({}, { iss: "https://evil.example" }), ok)).rejects.toThrow();
    await expect(verifyIdToken(await mint({}, { exp: "-1m" }), ok)).rejects.toThrow();
    await expect(verifyIdToken(await mint({ nonce: "zzz" }), ok)).rejects.toThrow("nonce");
    const other = await generateKeyPair("RS256");
    const forged = await new SignJWT({ nonce: "n1" }).setProtectedHeader({ alg: "RS256", kid: "k1" }).setSubject("s").setIssuer("https://accounts.google.com").setAudience("cid").setExpirationTime("5m").sign(other.privateKey);
    await expect(verifyIdToken(forged, ok)).rejects.toThrow();
  });
});

describe("session tokens", () => {
  it("expire and cannot be forged or reused for another purpose", async () => {
    const { readSessionToken } = await import("@/lib/server/session");
    const t = signToken("session", { shopId: "s1" }, 1000, Date.now());
    expect(readSessionToken(t)).toBe("s1");
    expect(readSessionToken(signToken("session", { shopId: "s1" }, 1000, Date.now() - 5000))).toBeNull();
    expect(readSessionToken(signToken("code", { shopId: "s1" }, 60_000))).toBeNull();
    expect(readSessionToken(`${t}x`)).toBeNull();
    expect(readSessionToken(null)).toBeNull();
  });
});
