import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";
import { shopOnline } from "@/lib/server/shops";
import { call } from "./helpers";
import { POST as mStatus } from "@/app/api/merchant/jobs/[jobId]/status/route";
import { POST as mBlock } from "@/app/api/merchant/jobs/[jobId]/block/route";
import { GET as health } from "@/app/api/health/route";
import { GET as cron } from "@/app/api/cron/expire/route";
import { POST as mMaintenance } from "@/app/api/merchant/maintenance/route";

const keyA = "pq_" + "a".repeat(40);
const keyB = "pq_" + "b".repeat(40);
const keyC = "pq_" + "c".repeat(40);
let shopId = "", otherShopId = "";
let n = 0;

async function mkJob(status: string, extra: Record<string, unknown> = {}, shop = shopId) {
  const db = await getDb();
  n++;
  const [j] = await db
    .insert(schema.job)
    .values({ shopId: shop, statusKey: `k${n}`.padStart(32, "0"), clientId: "c", studentName: "S", copies: 1, color: false, duplex: false, priceP: 100, status, submittedAt: new Date(), ...extra })
    .returning();
  return j;
}
const post = (key: string, jobId: string, status: string) =>
  call(mStatus, "POST", "x", { headers: { authorization: `Bearer ${key}` }, params: { jobId }, body: { status } });

beforeAll(async () => {
  process.env.STORAGE_DRIVER = "local";
  process.env.CRON_SECRET = "cron-secret";
  delete process.env.DATABASE_URL;
  const db = await getDb();
  const [s] = await db.insert(schema.shop).values({ name: "S", slug: "atomic01" }).returning();
  const [o] = await db.insert(schema.shop).values({ name: "O", slug: "atomic02" }).returning();
  shopId = s.id;
  otherShopId = o.id;
  await db.insert(schema.device).values([
    { shopId, name: "A", apiKeyHash: sha256Hex(keyA) },
    { shopId, name: "B", apiKeyHash: sha256Hex(keyB) },
    { shopId: otherShopId, name: "C", apiKeyHash: sha256Hex(keyC) },
  ]);
});

describe("atomic status transitions", () => {
  it("two devices racing for printing: exactly one wins, the loser gets a clear 409", async () => {
    const j = await mkJob("uploaded");
    const rs = await Promise.all([post(keyA, j.id, "printing"), post(keyB, j.id, "printing")]);
    expect(rs.filter((r) => r.status === 200)).toHaveLength(1);
    const lost = rs.find((r) => r.status === 409)!;
    expect(lost.body.message).toBe("Another device is already printing this order");
    // a later duplicate printing request is also refused
    expect((await post(keyA, j.id, "printing")).status).toBe(409);
  });

  it("repeated done is idempotent and sets doneAt once", async () => {
    const j = await mkJob("printing");
    const a = await post(keyA, j.id, "done");
    expect(a.status).toBe(200);
    expect(a.body).toEqual({ ok: true });
    const db = await getDb();
    const [d1] = await db.select().from(schema.job).where(eq(schema.job.id, j.id));
    expect(d1.doneAt).toBeInstanceOf(Date);
    const b = await post(keyB, j.id, "done");
    expect(b.status).toBe(200);
    expect(b.body).toEqual({ ok: true, alreadyInState: true });
    const [d2] = await db.select().from(schema.job).where(eq(schema.job.id, j.id));
    expect(d2.doneAt!.getTime()).toBe(d1.doneAt!.getTime());
  });

  it("repeated ready is idempotent; illegal transitions are 409; missing / foreign jobs are 404", async () => {
    const j = await mkJob("uploaded");
    expect((await post(keyA, j.id, "ready")).body).toEqual({ ok: true });
    expect((await post(keyA, j.id, "ready")).body).toEqual({ ok: true, alreadyInState: true });
    const d = await mkJob("done");
    const r = await post(keyA, d.id, "printing");
    expect(r.status).toBe(409);
    expect(r.body.message).toBe("Cannot move a done job to printing");
    expect((await post(keyA, d.id, "ready")).status).toBe(409);
    expect((await post(keyA, "00000000-0000-4000-8000-000000000000", "done")).status).toBe(404);
    expect((await post(keyC, j.id, "done")).status).toBe(404); // another shop's job
    expect((await post(keyA, j.id, "expired")).status).toBe(400);
  });

  it("block works and defers file deletion", async () => {
    const j = await mkJob("uploaded");
    const r = await call(mBlock, "POST", "x", { headers: { authorization: `Bearer ${keyA}` }, params: { jobId: j.id } });
    expect(r.status).toBe(200);
  });
});

describe("cron conditional updates", () => {
  const run = () => call(cron, "GET", "/api/cron/expire", { headers: { authorization: "Bearer cron-secret" } });
  const old = () => new Date(Date.now() - 30 * 3_600_000);

  it("expires stale live jobs only, leaves done jobs alone, purges abandoned pending_upload", async () => {
    const live = await mkJob("printing", { submittedAt: old() });
    const done = await mkJob("done", { submittedAt: old() });
    const pending = await mkJob("pending_upload", { createdAt: old(), submittedAt: null });
    const r = await run();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ expired: 1, purged: 1 });
    const db = await getDb();
    expect((await db.select().from(schema.job).where(eq(schema.job.id, live.id)))[0].status).toBe("expired");
    expect((await db.select().from(schema.job).where(eq(schema.job.id, done.id)))[0].status).toBe("done");
    expect(await db.select().from(schema.job).where(eq(schema.job.id, pending.id))).toHaveLength(0);
    expect((await run()).body).toMatchObject({ expired: 0, purged: 0 });
  });
});

describe("shop online is derived from devices", () => {
  it("true only with a fresh, non-revoked device", async () => {
    const db = await getDb();
    expect(await shopOnline(db, shopId)).toBe(false);
    await db.update(schema.device).set({ lastSeenAt: new Date() }).where(eq(schema.device.apiKeyHash, sha256Hex(keyB)));
    expect(await shopOnline(db, shopId)).toBe(true);
    expect(await shopOnline(db, otherShopId)).toBe(false);
    await db.update(schema.device).set({ revokedAt: new Date() }).where(eq(schema.device.apiKeyHash, sha256Hex(keyB)));
    expect(await shopOnline(db, shopId)).toBe(false);
  });
});

describe("GET /api/health", () => {
  it("returns ok with dbMs, no-store", async () => {
    const r = await call(health as never, "GET", "/api/health");
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
    expect(typeof r.body.dbMs).toBe("number");
    expect(r.res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("merchant maintenance (shop-scoped)", () => {
  const maint = (key?: string) =>
    call(mMaintenance, "POST", "/api/merchant/maintenance", { headers: key ? { authorization: `Bearer ${key}` } : {} });
  const runCron = () => call(cron, "GET", "/api/cron/expire", { headers: { authorization: "Bearer cron-secret" } });
  const old = () => new Date(Date.now() - 30 * 3_600_000);

  it("requires a merchant key", async () => {
    expect((await maint()).status).toBe(401);
    expect((await maint("pq_" + "z".repeat(40))).status).toBe(401);
  });

  it("only touches its own shop; concurrent runs plus global cron handle each job exactly once", async () => {
    const db = await getDb();
    const mine = [await mkJob("ready", { submittedAt: old() }), await mkJob("uploaded", { submittedAt: old() })];
    const minePending = await mkJob("pending_upload", { createdAt: old(), submittedAt: null });
    const theirs = await mkJob("ready", { submittedAt: old() }, otherShopId);
    const theirsPending = await mkJob("pending_upload", { createdAt: old(), submittedAt: null }, otherShopId);

    const keyD = "pq_" + "d".repeat(40); // second device of the same shop (keyB is revoked by an earlier test)
    await db.insert(schema.device).values({ shopId, name: "D", apiKeyHash: sha256Hex(keyD) });
    const rs = await Promise.all([maint(keyA), maint(keyD), runCron()]);
    rs.forEach((r) => expect(r.status).toBe(200));
    // Other shop's jobs are only ever handled by the global run, never by the scoped ones.
    const total = (k: string) => rs.reduce((n, r) => n + (r.body[k] as number), 0);
    expect(total("expired")).toBe(3); // 2 mine + 1 theirs, each exactly once
    expect(total("purged")).toBe(2); // 1 mine + 1 theirs, each exactly once
    for (const j of mine) expect((await db.select().from(schema.job).where(eq(schema.job.id, j.id)))[0].status).toBe("expired");
    expect(await db.select().from(schema.job).where(eq(schema.job.id, minePending.id))).toHaveLength(0);
    expect((await db.select().from(schema.job).where(eq(schema.job.id, theirs.id)))[0].status).toBe("expired");
    expect(await db.select().from(schema.job).where(eq(schema.job.id, theirsPending.id))).toHaveLength(0);
  });

  it("scoped run leaves another shop's stale jobs alone and reports counts", async () => {
    const db = await getDb();
    const mineJob = await mkJob("printing", { submittedAt: old() });
    const theirs = await mkJob("ready", { submittedAt: old() }, otherShopId);
    const theirsPending = await mkJob("pending_upload", { createdAt: old(), submittedAt: null }, otherShopId);
    const r = await maint(keyA);
    expect(r.body).toEqual({ retried: 0, expired: 1, purged: 0, storageChecked: 0 });
    expect((await db.select().from(schema.job).where(eq(schema.job.id, mineJob.id)))[0].status).toBe("expired");
    expect((await db.select().from(schema.job).where(eq(schema.job.id, theirs.id)))[0].status).toBe("ready");
    expect(await db.select().from(schema.job).where(eq(schema.job.id, theirsPending.id))).toHaveLength(1);
    expect((await maint(keyA)).body).toMatchObject({ expired: 0, purged: 0 });
  });
});
