import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { ringShop } from "@/lib/server/realtime";
import { fail, isResponse, json, parseBody } from "@/lib/server/http";
import { formatToken, istDate } from "@/lib/token";
import { statusKeySchema, uuidSchema } from "@/lib/validation";
import { withMetrics } from "@/lib/server/metrics";

type Ctx = { params: Promise<{ jobId: string }> };
const { shop, job, jobFile, payment } = schema;

async function handle(req: Request, { params }: Ctx) {
  const { jobId } = await params;
  if (!uuidSchema.safeParse(jobId).success) return fail("not_found", "Not found");
  const body = await parseBody(req, statusKeySchema);
  if (isResponse(body)) return body;

  const db = await getDb();
  let submittedShop: string | null = null;
  const res = await db.transaction(async (tx) => {
    // Lock the job row and read its files in the same statement.
    const rows = await tx
      .select({ j: job, f: jobFile })
      .from(job)
      .leftJoin(jobFile, eq(jobFile.jobId, job.id))
      .where(eq(job.id, jobId))
      .for("update", { of: job });
    const j = rows[0]?.j;
    if (!j || j.statusKey !== body.statusKey) return fail("not_found", "Not found");
    if (j.token) return json({ token: j.token, statusUrl: `/status/${j.statusKey}` });
    if (j.status !== "pending_upload") return fail("conflict", "This order can no longer be submitted.");

    const files = rows.flatMap((r) => (r.f ? [r.f] : []));
    if (files.length === 0 || files.some((f) => !f.uploaded)) return fail("conflict", "All files must finish uploading first.");

    const now = new Date();
    const today = istDate(now);
    // Atomic per-shop daily counter: resets when token_day differs from today (Asia/Kolkata).
    const [s] = await tx
      .update(shop)
      .set({
        tokenCounter: sql`case when ${shop.tokenDay} = ${today}::date then ${shop.tokenCounter} + 1 else 1 end`,
        tokenDay: today,
      })
      .where(eq(shop.id, j.shopId))
      .returning({ n: shop.tokenCounter });
    const token = formatToken(now, s.n);

    // Independent statements on the same connection are pipelined.
    await Promise.all([
      tx.update(job).set({ token, status: "uploaded", submittedAt: now, updatedAt: now }).where(eq(job.id, jobId)),
      tx
        .insert(payment)
        .values({ jobId, mode: "counter", amountP: j.priceP, status: "pending" })
        .onConflictDoNothing({ target: payment.jobId }),
    ]);
    submittedShop = j.shopId;
    return json({ token, statusUrl: `/status/${j.statusKey}` });
  });
  if (submittedShop) ringShop(submittedShop); // after commit
  return res;
}

export const POST = withMetrics("jobs.submit", handle);
