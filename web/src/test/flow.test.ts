import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { getDb, schema } from "@/lib/db";
import { localStorageDriver } from "@/lib/storage/local";

import { GET as getShop } from "@/app/api/shops/[slug]/route";
import { POST as createJob } from "@/app/api/shops/[slug]/jobs/route";
import { POST as complete } from "@/app/api/jobs/[jobId]/files/[fileId]/complete/route";
import { POST as submit } from "@/app/api/jobs/[jobId]/submit/route";
import { GET as getStatus } from "@/app/api/status/[statusKey]/route";
import { POST as activate } from "@/app/api/merchant/activate/route";
import { createShop } from "@/lib/server/accounts";
import { createActivationCode } from "@/lib/server/activation";
import { GET as mShop, PATCH as patchShop } from "@/app/api/merchant/shop/route";
import { GET as mJobs } from "@/app/api/merchant/jobs/route";
import { GET as mAccess } from "@/app/api/merchant/jobs/[jobId]/files/[fileId]/access/route";
import { POST as mPageCheck } from "@/app/api/merchant/jobs/[jobId]/page-check/route";
import { POST as mStatus } from "@/app/api/merchant/jobs/[jobId]/status/route";
import { GET as mSummary } from "@/app/api/merchant/summary/route";
import { istDayBounds } from "@/lib/server/time";
import { POST as mBlock } from "@/app/api/merchant/jobs/[jobId]/block/route";
import { GET as cron } from "@/app/api/cron/expire/route";
import { PUT as devUpload } from "@/app/api/dev-storage/upload/[sessionId]/route";
import { GET as devFile } from "@/app/api/dev-storage/files/[id]/route";

const BASE = "http://localhost:3000";
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function pdf(size: number): Buffer {
  const head = Buffer.from("%PDF-1.4\n% test file\n");
  const out = Buffer.alloc(size, 0x20);
  head.copy(out);
  return out;
}

let apiKey = "";
let slug = "";
let cookie = "";
const auth = () => ({ authorization: `Bearer ${apiKey}` });

async function call(handler: (r: Request, c: never) => Promise<Response>, method: string, url: string, opts: { body?: unknown; headers?: Record<string, string>; params?: Record<string, string>; raw?: Buffer } = {}) {
  const init: RequestInit = { method, headers: { ...(opts.headers ?? {}) } };
  if (opts.raw) init.body = new Uint8Array(opts.raw);
  else if (opts.body !== undefined) {
    init.body = JSON.stringify(opts.body);
    (init.headers as Record<string, string>)["content-type"] = "application/json";
  }
  const res = await handler(new Request(`${BASE}${url.startsWith("/") ? url : "/" + url}`, init), { params: Promise.resolve(opts.params ?? {}) } as never);
  const text = await res.text();
  let body: Json = {};
  try { body = JSON.parse(text); } catch { /* empty / non-json */ }
  return { res, status: res.status, body, text };
}

async function newJob(extra: Json = {}, size = 300_000) {
  const r = await call(createJob, "POST", `/api/shops/${slug}/jobs`, {
    params: { slug },
    headers: cookie ? { cookie } : {},
    body: { studentName: "Priya", message: "staple please", copies: 2, color: false, duplex: true,
      files: [{ name: "notes.pdf", size, pages: 24, pageRange: "" }], ...extra },
  });
  const set = r.res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return r;
}

async function uploadFile(uploadUrl: string, data: Buffer) {
  const id = uploadUrl.split("/").pop()!;
  const total = data.length;
  const half = Math.floor(total / 2);
  const put = (start: number, end: number, raw?: Buffer) =>
    call(devUpload as never, "PUT", new URL(uploadUrl).pathname, {
      params: { sessionId: id },
      headers: { "content-range": raw ? `bytes ${start}-${end}/${total}` : `bytes */${total}` },
      raw: raw ?? Buffer.alloc(0),
    });
  const first = await put(0, half - 1, data.subarray(0, half));
  expect(first.status).toBe(308);
  expect(first.res.headers.get("range")).toBe(`bytes=0-${half - 1}`);
  const q = await put(0, 0); // offset query
  expect(q.status).toBe(308);
  expect(q.res.headers.get("range")).toBe(`bytes=0-${half - 1}`);
  const last = await put(half, total - 1, data.subarray(half));
  expect(last.status).toBe(200);
  expect(last.body.id).toBe(id);
  return last.body.id as string;
}

beforeAll(() => {
  process.env.STORAGE_DRIVER = "local";
  process.env.PUBLIC_BASE_URL = BASE;
  process.env.CRON_SECRET = "cron-secret";
  process.env.LOCAL_STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pq-test-"));
  delete process.env.DATABASE_URL;
});

describe("end to end", () => {
  let jobId = "", fileId = "", statusKey = "", storageId = "";

  it("activates a shop; unknown shop 404s; auth required", async () => {
    const db = await getDb();
    const sh = await createShop(db, { name: "Ravi Xerox", googleSub: "flow-sub", googleEmail: "ravi@example.com" });
    const { code } = await createActivationCode(db, sh.id);
    const r = await call(activate, "POST", "/api/merchant/activate", { body: { code, deviceName: "SHOP-PC" } });
    expect(r.status).toBe(200);
    expect(r.body.apiKey).toMatch(/^pq_[0-9a-f]{40}$/);
    expect(r.body.shop.slug).toMatch(/^[a-z0-9]{8}$/);
    expect(r.body.shop.publicUrl).toBe(`${BASE}/s/${r.body.shop.slug}`);
    apiKey = r.body.apiKey;
    slug = r.body.shop.slug;

    expect((await call(getShop, "GET", "/x", { params: { slug: "nope" } })).status).toBe(404);
    expect((await call(mShop, "GET", "/api/merchant/shop")).status).toBe(401);
    expect((await call(mShop, "GET", "/api/merchant/shop", { headers: { authorization: `Bearer pq_${"0".repeat(40)}` } })).status).toBe(401);
  });

  it("shop is closed until the app heartbeats and opens it", async () => {
    let r = await call(getShop, "GET", "/x", { params: { slug } });
    expect(r.body).toMatchObject({ name: "Ravi Xerox", status: "closed", online: false, queueLength: 0 });
    expect(r.body).not.toHaveProperty("prepayRequired");
    r = await call(mJobs, "GET", "/api/merchant/jobs", { headers: auth() }); // heartbeat
    expect(r.body.jobs).toEqual([]);
    expect(r.body.realtime).toBeNull(); // not configured in tests
    expect((await call(mShop, "GET", "/api/merchant/shop", { headers: auth() })).body.realtime).toBeNull();
    const g = await call(getShop, "GET", "/x", { params: { slug } });
    expect(g.body).toMatchObject({ status: "closed", online: true }); // owner status still closed
    const p = await call(patchShop, "PATCH", "/api/merchant/shop", { headers: auth(), body: { status: "open" } });
    expect(p.status).toBe(200);
    expect(p.body).toMatchObject({ status: "open", storageDriver: "local", googleConnected: false, realtime: null });
    expect((await call(getShop, "GET", "/x", { params: { slug } })).body.status).toBe("open");
  });

  it("patch validation", async () => {
    // payments are gone: prepay / UPI fields are rejected
    expect((await call(patchShop, "PATCH", "/x", { headers: auth(), body: { prepayRequired: true } })).status).toBe(400);
    expect((await call(patchShop, "PATCH", "/x", { headers: auth(), body: { upiId: "ravi@upi" } })).status).toBe(400);
    expect((await call(patchShop, "PATCH", "/x", { headers: auth(), body: { prices: { bwSingleP: 300 } } })).body.prices.bwSingleP).toBe(300);
    await call(patchShop, "PATCH", "/x", { headers: auth(), body: { prices: { bwSingleP: 200 } } });
  });

  it("creates a job, uploads in 2 chunks with an offset query, completes", async () => {
    const data = pdf(300_000);
    const r = await newJob();
    expect(r.status).toBe(201);
    expect(r.body.priceP).toBe(2 * 24 * 150);
    expect(cookie).toMatch(/^pq_client=/);
    jobId = r.body.jobId; statusKey = r.body.statusKey; fileId = r.body.files[0].fileId;
    expect(r.body.files[0].uploadUrl).toMatch(/\/api\/dev-storage\/upload\//);

    // cannot submit before upload
    expect((await call(submit, "POST", "x", { params: { jobId }, body: { statusKey } })).status).toBe(409);
    // wrong statusKey
    expect((await call(complete, "POST", "x", { params: { jobId, fileId }, body: { statusKey: "0".repeat(32), storageFileId: "x" } })).status).toBe(404);
    // bogus storage id fails verification
    expect((await call(complete, "POST", "x", { params: { jobId, fileId }, body: { statusKey, storageFileId: "nope" } })).status).toBe(400);

    storageId = await uploadFile(r.body.files[0].uploadUrl, data);
    const c = await call(complete, "POST", "x", { params: { jobId, fileId }, body: { statusKey, storageFileId: storageId } });
    expect(c.body).toEqual({ ok: true });
    expect((await call(complete, "POST", "x", { params: { jobId, fileId }, body: { statusKey, storageFileId: storageId } })).status).toBe(200); // idempotent
  });

  it("submits (token A-n, idempotent) and reports status", async () => {
    const s = await call(submit, "POST", "x", { params: { jobId }, body: { statusKey } });
    expect(s.status).toBe(200);
    expect(s.body.token).toMatch(/^[A-Z]-1$/);
    expect(s.body.statusUrl).toBe(`/status/${statusKey}`);
    const again = await call(submit, "POST", "x", { params: { jobId }, body: { statusKey } });
    expect(again.body.token).toBe(s.body.token);

    const st = await call(getStatus, "GET", "x", { params: { statusKey } });
    expect(st.body).toMatchObject({
      token: s.body.token, shopName: "Ravi Xerox", status: "uploaded", priceP: 7200,
      payment: { mode: "counter", status: "pending" }, positionInQueue: 1, copies: 2, color: false, duplex: true,
      files: [{ name: "notes.pdf", selectedPages: 24 }], realtime: null,
    });
    expect(st.body.upi).toBeUndefined();
    expect((await call(getStatus, "GET", "x", { params: { statusKey: "f".repeat(32) } })).status).toBe(404);
    expect((await call(getShop, "GET", "x", { params: { slug } })).body.queueLength).toBe(1);
  });

  it("merchant sees it, downloads it and checks pages", async () => {
    const l = await call(mJobs, "GET", "/api/merchant/jobs", { headers: auth() });
    expect(l.body.jobs).toHaveLength(1);
    expect(l.body.jobs[0]).toMatchObject({
      jobId, studentName: "Priya", message: "staple please", status: "uploaded", pageMismatch: false,
      payment: { mode: "counter", status: "pending" },
      files: [{ fileId, name: "notes.pdf", pages: 24, pageRange: null, normalizedRange: "1-24", selectedPages: 24, actualPages: null }],
    });

    const acc = await call(mAccess, "GET", "x", { headers: auth(), params: { jobId, fileId } });
    expect(acc.body.url).toBe(`${BASE}/api/dev-storage/files/${storageId}`);
    const dl = await call(devFile as never, "GET", "x", { headers: { authorization: acc.body.authorization }, params: { id: storageId } });
    expect(dl.status).toBe(200);
    expect(dl.text.startsWith("%PDF")).toBe(true);
    expect((await call(devFile as never, "GET", "x", { params: { id: storageId } })).status).toBe(401);

    expect((await call(mPageCheck, "POST", "x", { headers: auth(), params: { jobId }, body: { files: [{ fileId, actualPages: 24 }] } })).body).toEqual({ pageMismatch: false });
    expect((await call(mPageCheck, "POST", "x", { headers: auth(), params: { jobId }, body: { files: [{ fileId, actualPages: 20 }] } })).body).toEqual({ pageMismatch: true });
  });

  it("enforces status transitions; done deletes the file", async () => {
    expect((await call(mStatus, "POST", "x", { headers: auth(), params: { jobId }, body: { status: "printing" } })).status).toBe(200);
    expect((await call(mStatus, "POST", "x", { headers: auth(), params: { jobId }, body: { status: "ready" } })).status).toBe(200);
    expect((await call(mStatus, "POST", "x", { headers: auth(), params: { jobId }, body: { status: "printing" } })).status).toBe(200);
    expect((await call(mStatus, "POST", "x", { headers: auth(), params: { jobId }, body: { status: "ready" } })).status).toBe(200);
    expect((await call(mStatus, "POST", "x", { headers: auth(), params: { jobId }, body: { status: "bogus" } })).status).toBe(400);
    expect((await call(mStatus, "POST", "x", { headers: auth(), params: { jobId }, body: { status: "done" } })).status).toBe(200);
    expect((await call(mStatus, "POST", "x", { headers: auth(), params: { jobId }, body: { status: "printing" } })).status).toBe(409);

    expect(fs.existsSync(path.join(process.env.LOCAL_STORAGE_DIR!, `${storageId}.bin`))).toBe(false);
    const db = await getDb();
    const [f] = await db.select().from(schema.jobFile).where(eq(schema.jobFile.id, fileId));
    expect(f.deleted).toBe(true);
    expect((await call(mAccess, "GET", "x", { headers: auth(), params: { jobId, fileId } })).status).toBe(404);
    expect((await call(mJobs, "GET", "x", { headers: auth() })).body.jobs).toEqual([]);
  });

  it("jobs list carries an additive `recent` of done jobs (last 10, newest first, within 24 h)", async () => {
    const l = await call(mJobs, "GET", "/api/merchant/jobs", { headers: auth() });
    expect(l.body.jobs).toEqual([]);
    expect(l.body.recent).toHaveLength(1);
    expect(l.body.recent[0]).toMatchObject({
      jobId, status: "done", payment: { mode: "counter" },
      files: [{ fileId, name: "notes.pdf", pages: 24 }],
    });
    expect(typeof l.body.recent[0].doneAt).toBe("string");
    // Older than 24 h: dropped. Restored afterwards for the following tests.
    const db = await getDb();
    const [j] = await db.select().from(schema.job).where(eq(schema.job.id, jobId));
    await db.update(schema.job).set({ doneAt: new Date(Date.now() - 25 * 3_600_000) }).where(eq(schema.job.id, jobId));
    expect((await call(mJobs, "GET", "/api/merchant/jobs", { headers: auth() })).body.recent).toEqual([]);
    await db.update(schema.job).set({ doneAt: j.doneAt }).where(eq(schema.job.id, jobId));
    expect((await call(mJobs, "GET", "/api/merchant/jobs", { headers: auth() })).body.recent).toHaveLength(1);
  });

  it("summary counts today's done jobs, earnings and paid amounts (Asia/Kolkata day)", async () => {
    expect((await call(mSummary, "GET", "/api/merchant/summary")).status).toBe(401);
    const db = await getDb();
    const [j] = await db.select().from(schema.job).where(eq(schema.job.id, jobId));
    expect(j.doneAt).toBeInstanceOf(Date);
    const s = await call(mSummary, "GET", "/api/merchant/summary", { headers: auth() });
    expect(s.status).toBe(200);
    expect(s.body).toEqual({ todayDoneCount: 1, todayEarningsP: j.priceP, todayPaidP: 0 });
    // Nothing in the UI marks payments paid any more, but rows confirmed by older versions still count.
    await db.update(schema.payment).set({ status: "paid", confirmedAt: new Date() }).where(eq(schema.payment.jobId, jobId));
    expect((await call(mSummary, "GET", "/api/merchant/summary", { headers: auth() })).body.todayPaidP).toBe(j.priceP);
    // Done yesterday (IST) no longer counts as today.
    await db.update(schema.job).set({ doneAt: new Date(Date.now() - 36 * 3_600_000) }).where(eq(schema.job.id, jobId));
    await db.update(schema.payment).set({ confirmedAt: new Date(Date.now() - 36 * 3_600_000) }).where(eq(schema.payment.jobId, jobId));
    expect((await call(mSummary, "GET", "/api/merchant/summary", { headers: auth() })).body).toEqual({ todayDoneCount: 0, todayEarningsP: 0, todayPaidP: 0 });
  });

  it("istDayBounds follows the Asia/Kolkata calendar day", () => {
    // 2026-03-10 20:00 UTC = 2026-03-11 01:30 IST -> day starts 2026-03-10T18:30Z
    const { start, end } = istDayBounds(new Date("2026-03-10T20:00:00Z"));
    expect(start.toISOString()).toBe("2026-03-10T18:30:00.000Z");
    expect(end.toISOString()).toBe("2026-03-11T18:30:00.000Z");
    expect(istDayBounds(new Date("2026-03-10T18:29:59Z")).start.toISOString()).toBe("2026-03-09T18:30:00.000Z");
  });

  it("second job gets the next token; the student never sees payment options", async () => {
    const r = await newJob({ copies: 1, duplex: false }, 1000);
    await uploadSmall(r.body);
    const sub = await call(submit, "POST", "x", { params: { jobId: r.body.jobId }, body: { statusKey: r.body.statusKey } });
    expect(sub.body.token).toMatch(/^[A-Z]-2$/);
    const st = await call(getStatus, "GET", "x", { params: { statusKey: r.body.statusKey } });
    expect(st.body.payment).toEqual({ mode: "counter", status: "pending" });
    expect(st.body.upi).toBeUndefined();
  });

  it("rejects bad page ranges, oversize and non-PDF names", async () => {
    expect((await newJob({ files: [{ name: "a.pdf", size: 10, pages: 5, pageRange: "1-9" }] })).status).toBe(400);
    expect((await newJob({ files: [{ name: "a.pdf", size: 60 * 1024 * 1024, pages: 5 }] })).status).toBe(413);
    expect((await newJob({ files: [{ name: "a.docx", size: 10, pages: 5 }] })).status).toBe(400);
  });

  it("rejects an upload whose bytes are not a PDF", async () => {
    const r = await newJob({}, 100);
    const id = r.body.files[0].uploadUrl.split("/").pop();
    const bad = await call(devUpload as never, "PUT", `/api/dev-storage/upload/${id}`, {
      params: { sessionId: id }, headers: { "content-range": "bytes 0-99/100" }, raw: Buffer.alloc(100, 65),
    });
    expect(bad.status).toBe(400);
  });

  it("rejects completion after the upload window", async () => {
    const r = await newJob({}, 1000);
    await uploadRaw(r.body);
    const db = await getDb();
    await db.update(schema.jobFile).set({ uploadExpiresAt: new Date(Date.now() - 1000) }).where(eq(schema.jobFile.id, r.body.files[0].fileId));
    const c = await call(complete, "POST", "x", {
      params: { jobId: r.body.jobId, fileId: r.body.files[0].fileId },
      body: { statusKey: r.body.statusKey, storageFileId: r.body.files[0].uploadUrl.split("/").pop() },
    });
    expect(c.status).toBe(410);
    expect(c.body.error).toBe("expired");
  });

  it("blocks a client: job blocked, file deleted, later jobs rejected", async () => {
    const r = await newJob({}, 1000);
    await uploadSmall(r.body);
    await call(submit, "POST", "x", { params: { jobId: r.body.jobId }, body: { statusKey: r.body.statusKey } });
    expect((await call(mBlock, "POST", "x", { headers: auth(), params: { jobId: r.body.jobId } })).body).toEqual({ ok: true });
    expect((await call(getStatus, "GET", "x", { params: { statusKey: r.body.statusKey } })).body.status).toBe("blocked");
    const again = await newJob({}, 1000);
    expect(again.status).toBe(403);
    expect(again.body.error).toBe("blocked");
    // a different browser is unaffected
    const saved = cookie;
    cookie = "";
    expect((await newJob({}, 1000)).status).toBe(201);
    cookie = saved;
  });

  it("closed or paused shops reject new jobs", async () => {
    await call(patchShop, "PATCH", "/x", { headers: auth(), body: { status: "paused" } });
    let r = await newJob();
    expect(r.status).toBe(409);
    expect(r.body.error).toBe("shop_paused");
    await call(patchShop, "PATCH", "/x", { headers: auth(), body: { status: "closed" } });
    r = await newJob();
    expect(r.status).toBe(409);
    expect(r.body.error).toBe("shop_closed");
    // store-and-forward: a stale heartbeat does not close an open shop
    await call(patchShop, "PATCH", "/x", { headers: auth(), body: { status: "open" } });
    const db = await getDb();
    const [sh] = await db.select().from(schema.shop).where(eq(schema.shop.slug, slug));
    await db.update(schema.device).set({ lastSeenAt: new Date(Date.now() - 200_000) }).where(eq(schema.device.shopId, sh.id));
    const g = await call(getShop, "GET", "x", { params: { slug } });
    expect(g.body).toMatchObject({ status: "open", online: false });
    cookie = ""; // earlier test blocked the previous client
    const offlineJob = await newJob();
    expect(offlineJob.body).toMatchObject({ jobId: expect.any(String) });
    const st = await call(getStatus, "GET", "/x", { params: { statusKey: offlineJob.body.statusKey } });
    expect(st.body.shopOnline).toBe(false);
  });

  it("cron expires old jobs and purges abandoned uploads", async () => {
    expect((await call(cron, "GET", "/api/cron/expire")).status).toBe(401);
    expect((await call(cron, "GET", "/api/cron/expire", { headers: { authorization: "Bearer wrong" } })).status).toBe(401);
    await call(patchShop, "PATCH", "/x", { headers: auth(), body: { status: "open" } });
    cookie = ""; // the previous cookie belongs to the blocked client
    const r = await newJob({}, 1000);
    const db = await getDb();
    await db.update(schema.job).set({ createdAt: new Date(Date.now() - 2 * 3_600_000) }).where(eq(schema.job.id, r.body.jobId));
    const old = await newJob({}, 1000);
    await uploadSmall(old.body);
    await call(submit, "POST", "x", { params: { jobId: old.body.jobId }, body: { statusKey: old.body.statusKey } });
    await db.update(schema.job).set({ submittedAt: new Date(Date.now() - 25 * 3_600_000) }).where(eq(schema.job.id, old.body.jobId));
    const c = await call(cron, "GET", "/api/cron/expire", { headers: { authorization: "Bearer cron-secret" } });
    expect(c.body).toEqual({ expired: 1, purged: 1, retried: 0 });
    expect((await call(getStatus, "GET", "x", { params: { statusKey: old.body.statusKey } })).body.status).toBe("expired");
    expect((await call(getStatus, "GET", "x", { params: { statusKey: r.body.statusKey } })).status).toBe(404);
  });

  it("cron retries failed storage deletes for finished jobs", async () => {
    const j = await newJob({}, 1000);
    await uploadSmall(j.body);
    await call(submit, "POST", "x", { params: { jobId: j.body.jobId }, body: { statusKey: j.body.statusKey } });
    const db = await getDb();
    await db.update(schema.job).set({ status: "done" }).where(eq(schema.job.id, j.body.jobId));
    const files = () => db.select().from(schema.jobFile).where(eq(schema.jobFile.jobId, j.body.jobId));
    const run = () => call(cron, "GET", "/api/cron/expire", { headers: { authorization: "Bearer cron-secret" } });

    const spy = vi.spyOn(localStorageDriver, "delete").mockRejectedValueOnce(new Error("drive down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await run()).body).toEqual({ expired: 0, purged: 0, retried: 1 });
      expect((await files())[0].deleted).toBe(false);
      expect((await run()).body).toEqual({ expired: 0, purged: 0, retried: 1 });
      expect((await files())[0].deleted).toBe(true);
      expect((await run()).body.retried).toBe(0);
    } finally {
      spy.mockRestore();
      err.mockRestore();
    }
  });
});

async function uploadRaw(job: Json) {
  const url: string = job.files[0].uploadUrl;
  const id = url.split("/").pop()!;
  const data = pdf(1000);
  const res = await call(devUpload as never, "PUT", new URL(url).pathname, {
    params: { sessionId: id }, headers: { "content-range": `bytes 0-${data.length - 1}/${data.length}` }, raw: data,
  });
  expect(res.status).toBe(200);
}

async function uploadSmall(job: Json) {
  await uploadRaw(job);
  const id = job.files[0].uploadUrl.split("/").pop()!;
  const c = await call(complete, "POST", "x", {
    params: { jobId: job.jobId, fileId: job.files[0].fileId },
    body: { statusKey: job.statusKey, storageFileId: id },
  });
  expect(c.status).toBe(200);
}
