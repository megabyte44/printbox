import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db";
import { createShop, upsertGoogleShop } from "@/lib/server/accounts";
import { createActivationCode } from "@/lib/server/activation";
import { POST as activate } from "@/app/api/merchant/activate/route";
import { PATCH as patchShop } from "@/app/api/merchant/shop/route";
import { POST as createJob } from "@/app/api/shops/[slug]/jobs/route";
import { POST as complete } from "@/app/api/jobs/[jobId]/files/[fileId]/complete/route";
import { POST as submit } from "@/app/api/jobs/[jobId]/submit/route";
import { PUT as relay } from "@/app/api/upload-relay/[fileId]/route";
import { GET as mJobs } from "@/app/api/merchant/jobs/route";
import { GET as mAccess } from "@/app/api/merchant/jobs/[jobId]/files/[fileId]/access/route";
import { GET as devFile } from "@/app/api/dev-storage/files/[id]/route";
import { BASE, call, pdf } from "./helpers";
import { schema } from "@/lib/db";

let slug = "";
let apiKey = "";
const auth = () => ({ authorization: `Bearer ${apiKey}` });

async function shopWithApp(sub: string) {
  const db = await getDb();
  const s = await createShop(db, { name: "Relay shop", googleSub: sub, googleEmail: null });
  const { code } = await createActivationCode(db, s.id);
  const r = await call(activate, "POST", "/x", { body: { code, deviceName: "PC" } });
  const key = r.body.apiKey as string;
  await call(patchShop, "PATCH", "/x", { headers: { authorization: `Bearer ${key}` }, body: { status: "open" } });
  return { slug: r.body.shop.slug as string, key };
}

const body = (size = 300_000) => ({ studentName: "Priya", copies: 1, color: false, duplex: false, files: [{ name: "a.pdf", size, pages: 3, pageRange: "" }] });

beforeAll(async () => {
  process.env.STORAGE_DRIVER = "local";
  process.env.PUBLIC_BASE_URL = BASE;
  process.env.LOCAL_STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "pq-relay-"));
  delete process.env.DATABASE_URL;
  ({ slug, key: apiKey } = await shopWithApp("relay-sub"));
});

describe("upload relay (local driver)", () => {
  it("UPLOAD_MODE defaults to auto and returns both a direct and a relay URL", async () => {
    delete process.env.UPLOAD_MODE;
    const r = await call(createJob, "POST", "/x", { params: { slug }, body: body() });
    expect(r.status).toBe(201);
    expect(r.body.uploadMode).toBe("auto");
    expect(r.body.files[0].uploadUrl).toMatch(/\/api\/dev-storage\/upload\//);
    expect(r.body.files[0].relayUrl).toBe(`/api/upload-relay/${r.body.files[0].fileId}?statusKey=${r.body.statusKey}`);
  });

  it("uploads, verifies, submits and the merchant downloads the same bytes", async () => {
    process.env.UPLOAD_MODE = "relay";
    try {
      const size = 5_000_000; // two relay-sized pieces
      const data = pdf(size);
      const r = await call(createJob, "POST", "/x", { params: { slug }, body: body(size) });
      expect(r.body.uploadMode).toBe("relay");
      const f = r.body.files[0];
      const url = new URL(f.relayUrl, BASE);
      const put = (range: string, raw: Buffer) => call(relay as never, "PUT", url.pathname + url.search, { params: { fileId: f.fileId }, headers: { "content-range": range }, raw });

      // offset query on a fresh session
      const q = await put(`bytes */${size}`, Buffer.alloc(0));
      expect(q.status).toBe(308);
      expect(q.res.headers.get("range")).toBeNull();

      const half = 4 * 1024 * 1024;
      const a = await put(`bytes 0-${half - 1}/${size}`, data.subarray(0, half));
      expect(a.status).toBe(308);
      expect(a.res.headers.get("range")).toBe(`bytes=0-${half - 1}`);
      const resume = await put(`bytes */${size}`, Buffer.alloc(0));
      expect(resume.res.headers.get("range")).toBe(`bytes=0-${half - 1}`);
      const b = await put(`bytes ${half}-${size - 1}/${size}`, data.subarray(half));
      expect(b.status).toBe(200);

      expect((await call(complete, "POST", "/x", { params: { jobId: r.body.jobId, fileId: f.fileId }, body: { statusKey: r.body.statusKey, storageFileId: b.body.id } })).status).toBe(200);
      const sub = await call(submit, "POST", "/x", { params: { jobId: r.body.jobId }, body: { statusKey: r.body.statusKey } });
      expect(sub.status).toBe(200);

      const jobs = await call(mJobs, "GET", "/x", { headers: auth() });
      const job = jobs.body.jobs.find((j: { jobId: string }) => j.jobId === r.body.jobId);
      const access = await call(mAccess, "GET", "/x", { headers: auth(), params: { jobId: job.jobId, fileId: f.fileId } });
      const file = await devFile(new Request(access.body.url, { headers: auth() }), { params: Promise.resolve({ id: b.body.id }) } as never);
      expect(Buffer.from(await file.arrayBuffer()).equals(data)).toBe(true);
    } finally {
      delete process.env.UPLOAD_MODE;
    }
  });

  it("rejects oversized chunks, wrong totals, bad keys and finished orders", async () => {
    const r = await call(createJob, "POST", "/x", { params: { slug }, body: body(9_000_000) });
    const f = r.body.files[0];
    const url = new URL(f.relayUrl, BASE);
    const put = (path: string, range: string, raw: Buffer, id = f.fileId) => call(relay as never, "PUT", path, { params: { fileId: id }, headers: { "content-range": range }, raw });
    expect((await put(url.pathname + url.search, "bytes 0-4999999/9000000", pdf(5_000_000))).status).toBe(413);
    expect((await put(url.pathname + url.search, "bytes 0-99/123", pdf(100))).status).toBe(400); // total != declared size
    expect((await put(url.pathname + "?statusKey=nope", "bytes */9000000", Buffer.alloc(0))).status).toBe(404);
    expect((await put(`/api/upload-relay/not-a-uuid?statusKey=${r.body.statusKey}`, "bytes */9000000", Buffer.alloc(0), "not-a-uuid")).status).toBe(404);
  });

  it("is refused after the upload window expires", async () => {
    const db = await getDb();
    const r = await call(createJob, "POST", "/x", { params: { slug }, body: body() });
    const f = r.body.files[0];
    await db.update(schema.jobFile).set({ uploadExpiresAt: new Date(Date.now() - 1000) }).where((await import("drizzle-orm")).eq(schema.jobFile.id, f.fileId));
    const url = new URL(f.relayUrl, BASE);
    const x = await call(relay as never, "PUT", url.pathname + url.search, { params: { fileId: f.fileId }, headers: { "content-range": "bytes */300000" }, raw: Buffer.alloc(0) });
    expect(x.status).toBe(410);
  });
});

describe("rate limits", () => {
  it("20 jobs per hour per client per shop, then 429 rate_limited with a friendly message", async () => {
    const s = await shopWithApp("rl-client");
    const cookie = "pq_client=3f0b8f0e-2c1a-4f7e-9a55-0d1f2a3b4c5d";
    let last = { status: 0, body: {} as Record<string, string> };
    for (let i = 0; i < 20; i++) {
      last = await call(createJob, "POST", "/x", { params: { slug: s.slug }, headers: { cookie }, body: body() });
      expect(last.status).toBe(201);
    }
    last = await call(createJob, "POST", "/x", { params: { slug: s.slug }, headers: { cookie }, body: body() });
    expect(last.status).toBe(429);
    expect(last.body.error).toBe("rate_limited");
    expect(last.body.message).toMatch(/wait/i);
    // another client (new cookie) and another shop are unaffected
    expect((await call(createJob, "POST", "/x", { params: { slug: s.slug }, body: body() })).status).toBe(201);
    expect((await call(createJob, "POST", "/x", { params: { slug }, headers: { cookie }, body: body() })).status).toBe(201);
  });

  it("60 jobs per hour per IP per shop", async () => {
    const s = await shopWithApp("rl-ip");
    const h = { "x-forwarded-for": "203.0.113.7, 10.0.0.1" };
    for (let i = 0; i < 60; i++) {
      const r = await call(createJob, "POST", "/x", { params: { slug: s.slug }, headers: h, body: body() });
      expect(r.status).toBe(201);
    }
    const r = await call(createJob, "POST", "/x", { params: { slug: s.slug }, headers: h, body: body() });
    expect(r.status).toBe(429);
    expect(r.body.error).toBe("rate_limited");
    expect((await call(createJob, "POST", "/x", { params: { slug: s.slug }, headers: { "x-forwarded-for": "198.51.100.9" }, body: body() })).status).toBe(201);
  });
});

describe("signing up again with the same Google account", () => {
  it("returns the same shop (no duplicate), even when two sign-ins race", async () => {
    const db = await getDb();
    const id = { sub: "same-google-sub", email: "owner@example.com", name: "Owner" };
    const tokens = { refreshToken: "r1", accessToken: "a1" };
    let folders = 0;
    const make = async () => `folder-${++folders}`;
    const a = await upsertGoogleShop(db, id, tokens, make);
    await db.update(schema.shop).set({ setupComplete: true, name: "Renamed shop" }).where((await import("drizzle-orm")).eq(schema.shop.id, a.id));
    const b = await upsertGoogleShop(db, id, { accessToken: "a2" }, make);
    expect(b.id).toBe(a.id);
    expect(b.slug).toBe(a.slug);
    expect(b).toMatchObject({ name: "Renamed shop", setupComplete: true, driveFolderId: a.driveFolderId });
    expect(folders).toBe(1);

    const [x, y] = await Promise.all([
      upsertGoogleShop(db, { sub: "racing-sub", email: null, name: null }, tokens, make),
      upsertGoogleShop(db, { sub: "racing-sub", email: null, name: null }, tokens, make),
    ]);
    expect(x.id).toBe(y.id);
    const rows = (await db.select().from(schema.shop)).filter((s) => s.googleSub === "same-google-sub" || s.googleSub === "racing-sub");
    expect(rows).toHaveLength(2);
  });
});
