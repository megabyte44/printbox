import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, schema } from "@/lib/db";
import { encrypt } from "@/lib/crypto";
import { createShop, reconnectGoogle } from "@/lib/server/accounts";
import { createActivationCode } from "@/lib/server/activation";
import { clearGdriveCaches, gdriveTuning } from "@/lib/storage/gdrive";
import { POST as activate } from "@/app/api/merchant/activate/route";
import { GET as mShop, PATCH as patchShop } from "@/app/api/merchant/shop/route";
import { GET as mJobs } from "@/app/api/merchant/jobs/route";
import { GET as getShop } from "@/app/api/shops/[slug]/route";
import { POST as createJob } from "@/app/api/shops/[slug]/jobs/route";
import { POST as complete } from "@/app/api/jobs/[jobId]/files/[fileId]/complete/route";
import { PUT as relay } from "@/app/api/upload-relay/[fileId]/route";
import { GET as cron } from "@/app/api/cron/expire/route";
import { BASE, call, pdf } from "./helpers";

const { shop } = schema;
const STUDENT_MSG = "This shop can't take files right now. Please ask at the counter.";

/** A tiny in-memory Google: token endpoint + the Drive v3 calls Printbox makes. */
class FakeGoogle {
  revoked = false;
  quotaFull = false;
  aboutFull = false;
  serverDown = false;
  folders = new Map<string, { trashed: boolean }>([["folder-1", { trashed: false }]]);
  files = new Map<string, { size: number; parent: string; fileRef: string; bytes: number }>();
  sessions = new Map<string, { size: number; parent: string; fileRef: string; received: number }>();
  tokenCalls = 0;
  n = 0;
  calls: string[] = [];

  json(status: number, body: unknown, headers: Record<string, string> = {}) {
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  }
  err(status: number, reason: string) {
    return this.json(status, { error: { code: status, message: reason, errors: [{ reason }] } });
  }

  handle = async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = (init.method ?? "GET").toUpperCase();
    this.calls.push(`${method} ${url.pathname}`);
    if (url.host === "oauth2.googleapis.com") {
      this.tokenCalls++;
      if (this.serverDown) return this.json(503, {});
      if (this.revoked) return this.json(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." });
      return this.json(200, { access_token: `at-${++this.n}`, expires_in: 3600 });
    }
    if (this.serverDown) return this.json(503, {});
    const p = url.pathname;
    if (p === "/upload/drive/v3/files" && method === "POST") {
      const body = JSON.parse(String(init.body)) as { parents: string[]; appProperties: { fileRef: string } };
      const size = Number((init.headers as Record<string, string>)["x-upload-content-length"]);
      const parent = body.parents[0];
      if (!this.folders.has(parent)) return this.err(404, "notFound");
      if (this.quotaFull) return this.err(403, "storageQuotaExceeded");
      const id = `sess-${++this.n}`;
      this.sessions.set(id, { size, parent, fileRef: body.appProperties.fileRef, received: 0 });
      return new Response(null, { status: 200, headers: { location: `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=${id}` } });
    }
    if (p === "/upload/drive/v3/files" && method === "PUT") {
      const s = this.sessions.get(url.searchParams.get("upload_id") ?? "");
      if (!s) return this.err(404, "notFound");
      const cr = /^bytes (?:\*|(\d+)-(\d+))\/(\d+)$/.exec((init.headers as Record<string, string>)["content-range"])!;
      if (cr[1] !== undefined) s.received = Number(cr[2]) + 1;
      if (s.received >= s.size) {
        const fid = `file-${++this.n}`;
        this.files.set(fid, { size: s.size, parent: s.parent, fileRef: s.fileRef, bytes: s.received });
        return this.json(200, { id: fid });
      }
      return new Response(null, { status: 308, headers: s.received ? { range: `bytes=0-${s.received - 1}` } : {} });
    }
    if (p === "/drive/v3/files" && method === "POST") {
      const id = `folder-${++this.n + 1}`;
      this.folders.set(id, { trashed: false });
      return this.json(200, { id });
    }
    if (p === "/drive/v3/about") {
      return this.json(200, { storageQuota: this.aboutFull ? { limit: "100", usage: "100" } : { limit: "1000", usage: "5" } });
    }
    const m = /^\/drive\/v3\/files\/([^/]+)$/.exec(p);
    if (m) {
      const id = decodeURIComponent(m[1]);
      if (method === "DELETE") return this.files.delete(id) ? new Response(null, { status: 204 }) : this.err(404, "notFound");
      const folder = this.folders.get(id);
      if (folder) return this.json(200, { id, trashed: folder.trashed, mimeType: "application/vnd.google-apps.folder" });
      const f = this.files.get(id);
      if (!f) return this.err(404, "notFound");
      return this.json(200, { id, size: String(f.size), mimeType: "application/pdf", parents: [f.parent], trashed: !!this.folders.get(f.parent)?.trashed, appProperties: { fileRef: f.fileRef } });
    }
    return this.json(500, { error: "unexpected " + method + " " + p });
  };
}

let g: FakeGoogle;
let slug = "";
let shopId = "";
let apiKey = "";
let n = 0;
const auth = () => ({ authorization: `Bearer ${apiKey}` });
const row = async () => (await (await getDb()).select().from(shop).where(eq(shop.id, shopId)).limit(1))[0];

async function newJob(size = 300_000) {
  return call(createJob, "POST", `/api/shops/${slug}/jobs`, {
    params: { slug },
    body: { studentName: "Priya", copies: 1, color: false, duplex: false, files: [{ name: "a.pdf", size, pages: 3, pageRange: "" }] },
  });
}

beforeAll(() => {
  process.env.STORAGE_DRIVER = "gdrive";
  process.env.PUBLIC_BASE_URL = BASE;
  process.env.CRON_SECRET = "cron-secret";
  process.env.GOOGLE_CLIENT_ID = "cid";
  process.env.GOOGLE_CLIENT_SECRET = "csec";
  process.env.TOKEN_ENC_KEY = Buffer.alloc(32, 7).toString("base64");
  delete process.env.DATABASE_URL;
  delete process.env.UPLOAD_MODE;
  gdriveTuning.sleep = async () => {};
});

beforeEach(async () => {
  g = new FakeGoogle();
  vi.stubGlobal("fetch", g.handle);
  clearGdriveCaches();
  const db = await getDb();
  const s = await createShop(db, { name: `Shop ${++n}`, googleSub: `sub-${n}`, googleEmail: "owner@example.com" });
  await db.update(shop).set({ googleRefreshTokenEnc: encrypt("refresh-1"), driveFolderId: "folder-1", setupComplete: true }).where(eq(shop.id, s.id));
  const { code } = await createActivationCode(db, s.id);
  const r = await call(activate, "POST", "/api/merchant/activate", { body: { code, deviceName: "PC" } });
  apiKey = r.body.apiKey;
  slug = r.body.shop.slug;
  shopId = s.id;
  await call(patchShop, "PATCH", "/api/merchant/shop", { headers: auth(), body: { status: "open" } });
});

describe("healthy shop", () => {
  it("reports storage ok and uploads through the relay end to end against Drive", async () => {
    process.env.UPLOAD_MODE = "relay";
    try {
      expect((await call(mShop, "GET", "/api/merchant/shop", { headers: auth() })).body.storage).toEqual({ status: "ok", message: null, fixUrl: null });
      const r = await newJob(600_000);
      expect(r.status).toBe(201);
      expect(r.body.uploadMode).toBe("relay");
      const f = r.body.files[0];
      expect(f.uploadUrl).toContain("upload_id=");
      const rel = new URL(f.relayUrl, BASE);
      const put = (range: string, body: Buffer) => call(relay as never, "PUT", rel.pathname + rel.search, { params: { fileId: f.fileId }, headers: { "content-range": range }, raw: body });
      const data = pdf(600_000);
      const a = await put("bytes 0-299999/600000", data.subarray(0, 300_000));
      expect(a.status).toBe(308);
      expect(a.res.headers.get("range")).toBe("bytes=0-299999");
      // the target is the stored session, never something the client sends
      const evil = await call(relay as never, "PUT", rel.pathname + "?statusKey=wrong", { params: { fileId: f.fileId }, headers: { "content-range": "bytes */600000" } });
      expect(evil.status).toBe(404);
      const b = await put("bytes 300000-599999/600000", data.subarray(300_000));
      expect(b.status).toBe(200);
      const done = await call(complete, "POST", "/x", { params: { jobId: r.body.jobId, fileId: f.fileId }, body: { statusKey: r.body.statusKey, storageFileId: b.body.id } });
      expect(done.status).toBe(200);
    } finally {
      delete process.env.UPLOAD_MODE;
    }
  });
});

describe("invalid_grant -> disconnected -> reconnect", () => {
  it("closes the shop for students, explains the fix to the merchant, and recovers on reconnect", async () => {
    g.revoked = true;
    clearGdriveCaches();
    const r = await newJob();
    expect(r.status).toBe(409);
    expect(r.body).toEqual({ error: "shop_closed", message: STUDENT_MSG });
    expect((await row()).storageStatus).toBe("disconnected");

    // students now see a closed shop with the friendly message and no technical detail
    const pub = await call(getShop, "GET", "/x", { params: { slug } });
    expect(pub.body).toMatchObject({ status: "closed", message: STUDENT_MSG });
    expect(pub.text).not.toMatch(/google|grant|drive/i);
    expect((await newJob()).status).toBe(409);

    // merchant API: shop + jobs both carry the same storage object
    const expected = { status: "disconnected", message: "Printbox lost access to your Google Drive. Reconnect to keep taking orders.", fixUrl: `${BASE}/dashboard/reconnect` };
    expect((await call(mShop, "GET", "/x", { headers: auth() })).body.storage).toEqual(expected);
    expect((await call(mJobs, "GET", "/x", { headers: auth() })).body.storage).toEqual(expected);

    // a different Google account can't reconnect this shop
    const db = await getDb();
    const s = await row();
    const tokens = { refreshToken: "refresh-2", accessToken: "at-x" };
    const folder = { usable: async () => true, make: async () => "folder-new" };
    expect(await reconnectGoogle(db, s, { sub: "someone-else", email: null, name: null }, tokens, folder)).toEqual({ ok: false, reason: "wrong_account" });
    expect(await reconnectGoogle(db, s, { sub: s.googleSub!, email: null, name: null }, { accessToken: "at-x" }, folder)).toEqual({ ok: false, reason: "no_offline" });
    expect((await row()).storageStatus).toBe("disconnected");

    // same account: restored, existing folder kept
    g.revoked = false;
    const ok = await reconnectGoogle(db, s, { sub: s.googleSub!, email: "owner@example.com", name: null }, tokens, folder);
    expect(ok.ok).toBe(true);
    const after = await row();
    expect(after).toMatchObject({ storageStatus: "ok", driveFolderId: "folder-1" });
    clearGdriveCaches();
    expect((await newJob()).status).toBe(201);
    expect((await call(getShop, "GET", "/x", { params: { slug } })).body.status).toBe("open");
    expect((await call(mShop, "GET", "/x", { headers: auth() })).body.storage.status).toBe("ok");
  });

  it("reconnect makes a new folder when the old one is unusable", async () => {
    const db = await getDb();
    const s = await row();
    const r = await reconnectGoogle(db, s, { sub: s.googleSub!, email: null, name: null }, { refreshToken: "r", accessToken: "a" }, { usable: async () => false, make: async () => "folder-fresh" });
    expect(r.ok && r.shop.driveFolderId).toBe("folder-fresh");
  });
});

describe("quota", () => {
  it("storageQuotaExceeded -> drive_full; the health cron clears it once there is space", async () => {
    g.quotaFull = true;
    const r = await newJob();
    expect(r.status).toBe(409);
    expect(r.body.message).toBe(STUDENT_MSG);
    expect((await row()).storageStatus).toBe("drive_full");
    expect((await call(mShop, "GET", "/x", { headers: auth() })).body.storage.message).toMatch(/full/i);

    g.quotaFull = false;
    const c = await call(cron, "GET", "/api/cron/expire", { headers: { authorization: "Bearer cron-secret" } });
    expect(c.status).toBe(200);
    expect(c.body.storageChecked).toBeGreaterThanOrEqual(1);
    expect((await row()).storageStatus).toBe("ok");
    expect((await newJob()).status).toBe(201);
  });

  it("a full account reported by about.get is caught by the health check", async () => {
    g.aboutFull = true;
    await call(cron, "GET", "/x", { headers: { authorization: "Bearer cron-secret" } });
    expect((await row()).storageStatus).toBe("drive_full");
  });
});

describe("folder self-heal", () => {
  it("a deleted folder is recreated and the upload carries on, invisibly", async () => {
    g.folders.delete("folder-1");
    clearGdriveCaches();
    const r = await newJob();
    expect(r.status).toBe(201);
    const s = await row();
    expect(s.driveFolderId).not.toBe("folder-1");
    expect(g.folders.has(s.driveFolderId!)).toBe(true);
    expect(s.storageStatus).toBe("ok");
    expect([...g.sessions.values()][0].parent).toBe(s.driveFolderId);
  });

  it("a trashed folder is replaced too", async () => {
    g.folders.get("folder-1")!.trashed = true;
    clearGdriveCaches();
    expect((await newJob()).status).toBe(201);
    expect((await row()).driveFolderId).not.toBe("folder-1");
  });
});

describe("transient Google failures", () => {
  it("retries with backoff, ends in `error`, and heals itself on the next merchant poll", async () => {
    g.serverDown = true;
    clearGdriveCaches();
    const r = await newJob();
    expect(r.status).toBe(409);
    expect(g.tokenCalls).toBe(4); // 1 try + 3 retries
    expect((await row()).storageStatus).toBe("error");
    expect((await call(getShop, "GET", "/x", { params: { slug } })).body.status).toBe("closed");

    g.serverDown = false;
    const poll = await call(mJobs, "GET", "/x", { headers: auth() });
    expect(poll.body.storage.status).toBe("ok");
    expect((await newJob()).status).toBe(201);
  });
});

describe("health cron", () => {
  it("checks shops not checked for 24 h (refreshing the token) and records storage_checked_at", async () => {
    const db = await getDb();
    const old = new Date(Date.now() - 25 * 3_600_000);
    await db.update(shop).set({ storageCheckedAt: old }).where(eq(shop.id, shopId));
    g.tokenCalls = 0;
    const c = await call(cron, "GET", "/x", { headers: { authorization: "Bearer cron-secret" } });
    expect(c.status).toBe(200);
    expect(g.tokenCalls).toBeGreaterThanOrEqual(1);
    const s = await row();
    expect(s.storageCheckedAt!.getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect(s.storageStatus).toBe("ok");

    // checked recently + healthy => left alone
    g.tokenCalls = 0;
    await call(cron, "GET", "/x", { headers: { authorization: "Bearer cron-secret" } });
    expect(g.tokenCalls).toBe(0);
  });

  it("a revoked grant found by the cron marks the shop disconnected", async () => {
    g.revoked = true;
    clearGdriveCaches();
    await call(cron, "GET", "/x", { headers: { authorization: "Bearer cron-secret" } });
    const s = await row();
    expect(s.storageStatus).toBe("disconnected");
    expect(s.storageCheckedAt).not.toBeNull();
  });
});
