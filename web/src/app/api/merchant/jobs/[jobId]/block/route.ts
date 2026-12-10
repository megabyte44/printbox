import { and, eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { runAfter } from "@/lib/server/after";
import { fail, isResponse, json } from "@/lib/server/http";
import { ringJob } from "@/lib/server/realtime";
import { deleteJobFiles, requireMerchant } from "@/lib/server/shops";
import { uuidSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ jobId: string }> };
const { job, blockedClient } = schema;

export async function POST(req: Request, { params }: Ctx) {
  const auth = await requireMerchant(req);
  if (isResponse(auth)) return auth;
  const { jobId } = await params;
  if (!uuidSchema.safeParse(jobId).success) return fail("not_found", "Job not found");
  const { db } = auth;
  const [j] = await db.select().from(job).where(and(eq(job.id, jobId), eq(job.shopId, auth.shop.id))).limit(1);
  if (!j) return fail("not_found", "Job not found");

  await db.update(job).set({ status: "blocked", updatedAt: new Date() }).where(eq(job.id, jobId));
  await db.insert(blockedClient).values({ shopId: auth.shop.id, clientId: j.clientId }).onConflictDoNothing();
  await runAfter(() => deleteJobFiles(db, auth.shop, jobId)); // never wait on Drive
  ringJob(auth.shop.id, j.statusKey);
  return json({ ok: true });
}
