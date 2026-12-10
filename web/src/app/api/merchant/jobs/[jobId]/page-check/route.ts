import { and, eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { parsePageRange } from "@/lib/pageRange";
import { fail, isResponse, json, parseBody } from "@/lib/server/http";
import { requireMerchant } from "@/lib/server/shops";
import { pageCheckSchema, uuidSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ jobId: string }> };
const { job, jobFile } = schema;

export async function POST(req: Request, { params }: Ctx) {
  const auth = await requireMerchant(req);
  if (isResponse(auth)) return auth;
  const { jobId } = await params;
  if (!uuidSchema.safeParse(jobId).success) return fail("not_found", "Job not found");
  const body = await parseBody(req, pageCheckSchema);
  if (isResponse(body)) return body;

  const { db } = auth;
  const [j] = await db.select().from(job).where(and(eq(job.id, jobId), eq(job.shopId, auth.shop.id))).limit(1);
  if (!j) return fail("not_found", "Job not found");
  const files = await db.select().from(jobFile).where(eq(jobFile.jobId, jobId));

  const actual = new Map(body.files.map((f) => [f.fileId, f.actualPages]));
  if (body.files.some((f) => !files.some((x) => x.id === f.fileId))) return fail("invalid_input", "Unknown file in request");
  for (const [id, n] of actual) await db.update(jobFile).set({ actualPages: n }).where(eq(jobFile.id, id));

  const mismatch = files.some((f) => {
    const n = actual.get(f.id) ?? f.actualPages;
    return n !== null && n !== undefined && (n !== f.pages || !parsePageRange(f.pageRange, n).ok);
  });
  await db.update(job).set({ pageMismatch: mismatch, updatedAt: new Date() }).where(eq(job.id, jobId));
  return json({ pageMismatch: mismatch });
}
