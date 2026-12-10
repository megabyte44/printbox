import { and, eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { fail, isResponse, json } from "@/lib/server/http";
import { requireMerchant } from "@/lib/server/shops";
import { withStorage } from "@/lib/server/storageOps";
import { uuidSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ jobId: string; fileId: string }> };
const { job, jobFile } = schema;

export async function GET(req: Request, { params }: Ctx) {
  const auth = await requireMerchant(req);
  if (isResponse(auth)) return auth;
  const { jobId, fileId } = await params;
  if (!uuidSchema.safeParse(jobId).success || !uuidSchema.safeParse(fileId).success) return fail("not_found", "Not found");
  const [row] = await auth.db
    .select({ f: jobFile })
    .from(jobFile)
    .innerJoin(job, eq(job.id, jobFile.jobId))
    .where(and(eq(jobFile.id, fileId), eq(job.id, jobId), eq(job.shopId, auth.shop.id)))
    .limit(1);
  if (!row || !row.f.uploaded || row.f.deleted || !row.f.storageFileId) return fail("not_found", "File not available");
  try {
    return json(await withStorage(auth.db, auth.shop, (d, ctx) => d.access(ctx, auth.apiKey, row.f.storageFileId!), { markOk: false }));
  } catch (e) {
    console.error("access failed:", e instanceof Error ? e.message : "unknown error");
    return fail("conflict", "Storage is not available right now");
  }
}
