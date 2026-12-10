import { and, eq, inArray, isNotNull, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import type { DB } from "@/lib/db";
import { schema } from "@/lib/db";
import { storageDriver } from "@/lib/env";
import { jobTopic, ring, shopTopic } from "@/lib/server/realtime";
import { deleteJobFiles } from "@/lib/server/shops";
import { checkShopStorage } from "@/lib/server/storageOps";

const { shop, job, jobFile } = schema;
const HOUR = 3_600_000;
const LIVE = ["uploaded", "printing", "ready"] as const;

export type MaintenanceCounts = { retried: number; expired: number; purged: number; storageChecked: number };

/**
 * Periodic housekeeping. Global (no shopId) is the cron backstop; with shopId every query is scoped to that
 * shop (the merchant app triggers it for its own shop). Every state change is a conditional update, so any
 * number of concurrent runs (cron, several devices) handle each job exactly once. Bounded to `limit` rows
 * per category per call; the next call picks up the rest.
 */
export async function runMaintenance(db: DB, opts: { shopId?: string; limit?: number; now?: number } = {}): Promise<MaintenanceCounts> {
  const { shopId } = opts;
  const limit = opts.limit ?? 50;
  const now = opts.now ?? Date.now();
  const scopeJob: SQL | undefined = shopId ? eq(job.shopId, shopId) : undefined;
  const shopOf = async (id: string) => (await db.select().from(shop).where(eq(shop.id, id)).limit(1))[0];

  // Retry stored-file deletes that failed earlier for jobs no longer swept below.
  const leftovers = await db
    .selectDistinct({ id: job.id, shopId: job.shopId })
    .from(job)
    .innerJoin(jobFile, eq(jobFile.jobId, job.id))
    .where(and(scopeJob, inArray(job.status, ["done", "expired", "blocked"]), eq(jobFile.deleted, false), isNotNull(jobFile.storageFileId)))
    .orderBy(job.id)
    .limit(limit);
  for (const j of leftovers) {
    const s = await shopOf(j.shopId);
    if (s) await deleteJobFiles(db, s, j.id);
  }

  const stale = await db
    .select()
    .from(job)
    .where(and(scopeJob, inArray(job.status, [...LIVE]), lt(job.submittedAt, new Date(now - 24 * HOUR))))
    .orderBy(job.submittedAt)
    .limit(limit);
  let expired = 0;
  for (const j of stale) {
    // Conditional: a job printed/done/blocked since the select above must not be resurrected as expired.
    const won = await db
      .update(job)
      .set({ status: "expired", updatedAt: new Date() })
      .where(and(eq(job.id, j.id), inArray(job.status, [...LIVE])))
      .returning({ id: job.id });
    if (won.length === 0) continue;
    expired++;
    const s = await shopOf(j.shopId);
    if (s) await deleteJobFiles(db, s, j.id);
    ring(shopTopic(j.shopId), jobTopic(j.statusKey));
  }

  const abandoned = await db
    .select()
    .from(job)
    .where(and(scopeJob, eq(job.status, "pending_upload"), lt(job.createdAt, new Date(now - HOUR))))
    .orderBy(job.createdAt)
    .limit(limit);
  let purged = 0;
  for (const j of abandoned) {
    // Claim it atomically first (only while still abandoned: the student may have submitted meanwhile), then
    // delete its stored files while the job_file rows still exist, then the row itself.
    const claimed = await db
      .update(job)
      .set({ status: "expired", updatedAt: new Date() })
      .where(and(eq(job.id, j.id), eq(job.status, "pending_upload")))
      .returning({ id: job.id });
    if (claimed.length === 0) continue;
    purged++;
    const s = await shopOf(j.shopId);
    if (s) await deleteJobFiles(db, s, j.id);
    await db.delete(job).where(and(eq(job.id, j.id), eq(job.status, "expired"))); // job_file + payment cascade
  }

  // Storage health: shops not checked for 24 h (keeps refresh tokens in use so Google never expires them for idleness)
  // and shops that are currently unhealthy (so they recover without anyone touching anything).
  let storageChecked = 0;
  if (storageDriver() === "gdrive") {
    const due = await db
      .select()
      .from(shop)
      .where(
        and(
          shopId ? eq(shop.id, shopId) : undefined,
          isNotNull(shop.googleRefreshTokenEnc),
          or(ne(shop.storageStatus, "ok"), isNull(shop.storageCheckedAt), lt(shop.storageCheckedAt, new Date(now - 24 * HOUR))),
        ),
      )
      .orderBy(sql`${shop.storageCheckedAt} asc nulls first`)
      .limit(limit);
    for (let i = 0; i < due.length; i += 5) {
      await Promise.all(due.slice(i, i + 5).map((s) => checkShopStorage(db, s)));
      storageChecked += Math.min(5, due.length - i);
    }
  }
  return { retried: leftovers.length, expired, purged, storageChecked };
}
