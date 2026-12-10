import { and, eq, inArray } from "drizzle-orm";
import { schema } from "@/lib/db";
import { runAfter } from "@/lib/server/after";
import { fail, isResponse, json, parseBody } from "@/lib/server/http";
import { withMetrics } from "@/lib/server/metrics";
import { ringJob } from "@/lib/server/realtime";
import { deleteJobFiles, requireMerchant } from "@/lib/server/shops";
import { TRANSITIONS, jobStatusSchema, uuidSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ jobId: string }> };
const { job } = schema;

/** Statuses a job may be in for a move to `target` to be legal. */
const predecessors = (target: string) => Object.entries(TRANSITIONS).filter(([, to]) => to.includes(target)).map(([from]) => from);

async function handle(req: Request, { params }: Ctx) {
  const auth = await requireMerchant(req);
  if (isResponse(auth)) return auth;
  const { jobId } = await params;
  if (!uuidSchema.safeParse(jobId).success) return fail("not_found", "Job not found");
  const body = await parseBody(req, jobStatusSchema);
  if (isResponse(body)) return body;

  const { db } = auth;
  const from = predecessors(body.status);
  const now = new Date();
  // One conditional UPDATE is the whole transition: it is atomic, so two devices racing for the same job
  // cannot both win.
  const won =
    from.length === 0
      ? []
      : await db
          .update(job)
          .set({ status: body.status, updatedAt: now, ...(body.status === "done" ? { doneAt: now } : {}) })
          .where(and(eq(job.id, jobId), eq(job.shopId, auth.shop.id), inArray(job.status, from)))
          .returning({ statusKey: job.statusKey });
  if (won.length > 0) {
    if (body.status === "done") await runAfter(() => deleteJobFiles(db, auth.shop, jobId)); // never wait on Drive
    ringJob(auth.shop.id, won[0].statusKey);
    return json({ ok: true });
  }

  const [j] = await db.select({ status: job.status }).from(job).where(and(eq(job.id, jobId), eq(job.shopId, auth.shop.id))).limit(1);
  if (!j) return fail("not_found", "Job not found");
  if (j.status === body.status) {
    // `printing` is the print claim: the loser must not print too.
    if (body.status === "printing") return fail("conflict", "Another device is already printing this order");
    return json({ ok: true, alreadyInState: true });
  }
  return fail("conflict", `Cannot move a ${j.status} job to ${body.status}`);
}

export const POST = withMetrics("merchant.status", handle);
