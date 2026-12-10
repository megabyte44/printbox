import { and, asc, eq, lt, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { withMetrics } from "@/lib/server/metrics";
import { fail, json } from "@/lib/server/http";
import { jobRealtime } from "@/lib/server/realtime";
import { shopOnlineSql } from "@/lib/server/shops";

type Ctx = { params: Promise<{ statusKey: string }> };
const { shop, job, jobFile, payment } = schema;

async function handle(_req: Request, { params }: Ctx) {
  const { statusKey } = await params;
  if (!/^[0-9a-f]{32}$/.test(statusKey)) return fail("not_found", "Status not found");
  const db = await getDb();
  // One round trip for job + shop name, then everything else in parallel.
  const [row] = await db
    .select({ j: job, shopName: shop.name, online: shopOnlineSql() })
    .from(job)
    .innerJoin(shop, eq(shop.id, job.shopId))
    .where(eq(job.statusKey, statusKey))
    .limit(1);
  if (!row) return fail("not_found", "Status not found");
  const { j } = row;
  const [files, [p], positionInQueue] = await Promise.all([
    db.select().from(jobFile).where(eq(jobFile.jobId, j.id)).orderBy(asc(jobFile.name)),
    db.select().from(payment).where(eq(payment.jobId, j.id)).limit(1),
    j.status === "uploaded" && j.submittedAt
      ? db
          .select({ n: sql<number>`count(*)::int` })
          .from(job)
          .where(and(eq(job.shopId, j.shopId), eq(job.status, "uploaded"), lt(job.submittedAt, j.submittedAt)))
          .then(([q]) => (q?.n ?? 0) + 1)
      : Promise.resolve(undefined),
  ]);

  return json({
    token: j.token,
    shopName: row.shopName,
    shopOnline: row.online === true,
    realtime: jobRealtime(statusKey),
    status: j.status,
    priceP: j.priceP,
    payment: p ? { mode: p.mode, status: p.status } : null,
    ...(positionInQueue !== undefined ? { positionInQueue } : {}),
    files: files.map((f) => ({ name: f.name, selectedPages: f.selectedPages })),
    copies: j.copies,
    color: j.color,
    duplex: j.duplex,
    createdAt: j.createdAt.toISOString(),
  });
}

export const GET = withMetrics("status.get", handle);
