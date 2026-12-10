import { and, eq, gte, lt, sql } from "drizzle-orm";
import { schema } from "@/lib/db";
import { isResponse, json } from "@/lib/server/http";
import { requireMerchant } from "@/lib/server/shops";
import { istDayBounds } from "@/lib/server/time";

const { job, payment } = schema;

export async function GET(req: Request) {
  const auth = await requireMerchant(req);
  if (isResponse(auth)) return auth;
  const { db, shop } = auth;
  const { start, end } = istDayBounds();

  const [[done], [paid]] = await Promise.all([
    db
    .select({ n: sql<number>`count(*)::int`, sum: sql<number>`coalesce(sum(${job.priceP}), 0)::int` })
    .from(job)
    .where(and(eq(job.shopId, shop.id), eq(job.status, "done"), gte(job.doneAt, start), lt(job.doneAt, end))),
    db
    .select({ sum: sql<number>`coalesce(sum(${payment.amountP}), 0)::int` })
    .from(payment)
    .innerJoin(job, eq(job.id, payment.jobId))
    .where(and(eq(job.shopId, shop.id), eq(payment.status, "paid"), gte(payment.confirmedAt, start), lt(payment.confirmedAt, end))),
  ]);

  return json({ todayDoneCount: done?.n ?? 0, todayEarningsP: done?.sum ?? 0, todayPaidP: paid?.sum ?? 0 });
}
