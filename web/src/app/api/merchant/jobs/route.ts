import { and, asc, desc, eq, gte, inArray } from "drizzle-orm";
import { schema } from "@/lib/db";
import { parsePageRange } from "@/lib/pageRange";
import { touchLastSeen } from "@/lib/server/heartbeat";
import { withMetrics } from "@/lib/server/metrics";
import { isResponse, json } from "@/lib/server/http";
import { shopRealtime } from "@/lib/server/realtime";
import { requireMerchant, storageOf } from "@/lib/server/shops";
import { checkShopStorage } from "@/lib/server/storageOps";
import { storageDriver } from "@/lib/env";

const { job, jobFile, payment } = schema;
const TOUCH_MS = 15_000;
/** "Recent" list in the app: this many finished jobs, no older than this. */
const RECENT_LIMIT = 10;
const RECENT_WINDOW_MS = 24 * 3_600_000;

async function handle(req: Request) {
  const auth = await requireMerchant(req);
  if (isResponse(auth)) return auth;
  const { db } = auth;
  const now = new Date();
  // Heartbeat lives on the device row only (never the hot shop row), throttled: the 150 s online window only needs a touch every ~15 s.
  const stale = (d: Date | null) => !d || now.getTime() - d.getTime() > TOUCH_MS;
  const touches: PromiseLike<unknown>[] = [];
  if (stale(auth.device.lastSeenAt)) touches.push(touchLastSeen(db, "device", auth.device.id, now));

  // An `error` status heals itself: the app's 3 s poll doubles as a retry trigger (throttled to once a minute).
  const sh = auth.shop;
  if (storageDriver() === "gdrive" && sh.storageStatus === "error" && (!sh.storageCheckedAt || now.getTime() - sh.storageCheckedAt.getTime() > 60_000)) {
    await checkShopStorage(db, sh, { quick: true });
  }

  // Independent reads run together: live jobs (+ their payment, 1:1) and their files, both scoped by shop.
  const liveStatuses = ["uploaded", "printing", "ready"];
  const [rows, files, recentRows] = await Promise.all([
    db
      .select({ j: job, p: payment })
      .from(job)
      .leftJoin(payment, eq(payment.jobId, job.id))
      .where(and(eq(job.shopId, sh.id), inArray(job.status, liveStatuses)))
      .orderBy(asc(job.submittedAt)),
    db
      .select({ f: jobFile })
      .from(jobFile)
      .innerJoin(job, eq(job.id, jobFile.jobId))
      .where(and(eq(job.shopId, sh.id), inArray(job.status, liveStatuses)))
      .orderBy(asc(jobFile.name)),
    // Additive `recent`: last finished jobs (done within 24 h), newest first. Old apps ignore it.
    db
      .select({ j: job, p: payment })
      .from(job)
      .leftJoin(payment, eq(payment.jobId, job.id))
      .where(and(eq(job.shopId, sh.id), eq(job.status, "done"), gte(job.doneAt, new Date(now.getTime() - RECENT_WINDOW_MS))))
      .orderBy(desc(job.doneAt))
      .limit(RECENT_LIMIT),
    ...touches,
  ]);
  const recentIds = recentRows.map(({ j }) => j.id);
  // Done jobs' files are deleted from storage but the rows (name, pages) stay, which is all the list needs.
  const recentFiles = recentIds.length
    ? await db.select({ f: jobFile }).from(jobFile).where(inArray(jobFile.jobId, recentIds)).orderBy(asc(jobFile.name))
    : [];
  const filesByJob = new Map<string, (typeof files)[number]["f"][]>();
  for (const { f } of [...files, ...recentFiles]) {
    const l = filesByJob.get(f.jobId);
    if (l) l.push(f);
    else filesByJob.set(f.jobId, [f]);
  }
  const shape = ({ j, p }: (typeof rows)[number]) => ({
    jobId: j.id,
    token: j.token,
    studentName: j.studentName,
    message: j.message,
    copies: j.copies,
    color: j.color,
    duplex: j.duplex,
    priceP: j.priceP,
    status: j.status,
    pageMismatch: j.pageMismatch,
    submittedAt: j.submittedAt?.toISOString() ?? null,
    doneAt: j.doneAt?.toISOString() ?? null,
    payment: p ? { mode: p.mode, status: p.status } : null,
    files: (filesByJob.get(j.id) ?? []).map((f) => {
      const r = parsePageRange(f.pageRange, f.pages);
      return {
        fileId: f.id,
        name: f.name,
        pages: f.pages,
        pageRange: f.pageRange,
        normalizedRange: r.ok ? r.normalized : `1-${f.pages}`,
        selectedPages: f.selectedPages,
        actualPages: f.actualPages,
      };
    }),
  });

  return json({
    serverTime: now.toISOString(),
    shopStatus: auth.shop.status,
    realtime: shopRealtime(sh.id),
    storage: storageOf(sh),
    jobs: rows.map(shape),
    recent: recentRows.map(shape),
  });
}

export const GET = withMetrics("merchant.jobs", handle);
