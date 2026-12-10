import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { fail, isResponse, json, parseBody } from "@/lib/server/http";
import { withStorage } from "@/lib/server/storageOps";
import { STUDENT_STORAGE_MESSAGE, isDriveError } from "@/lib/storage/errors";
import { completeSchema, uuidSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ jobId: string; fileId: string }> };
const { shop, job, jobFile } = schema;

export async function POST(req: Request, { params }: Ctx) {
  const { jobId, fileId } = await params;
  if (!uuidSchema.safeParse(jobId).success || !uuidSchema.safeParse(fileId).success) return fail("not_found", "Not found");
  const body = await parseBody(req, completeSchema);
  if (isResponse(body)) return body;

  const db = await getDb();
  // Job + file + shop in one round trip. Every miss answers the same not_found.
  const [row] = await db
    .select({ j: job, f: jobFile, s: shop })
    .from(job)
    .innerJoin(jobFile, and(eq(jobFile.id, fileId), eq(jobFile.jobId, job.id)))
    .innerJoin(shop, eq(shop.id, job.shopId))
    .where(eq(job.id, jobId))
    .limit(1);
  if (!row || row.j.statusKey !== body.statusKey) return fail("not_found", "Not found");
  const { j, f, s } = row;

  if (f.uploaded) return json({ ok: true }); // idempotent
  if (j.status !== "pending_upload") return fail("conflict", "This order can no longer accept files.");
  if (Date.now() > f.uploadExpiresAt.getTime()) return fail("expired", "The upload window has expired. Please start again.");

  let ok = false;
  try {
    ok = await withStorage(db, s, (d, ctx) => d.verify(ctx, body.storageFileId, { fileRef: f.id, size: f.sizeBytes }));
  } catch (e) {
    console.error("verify failed:", e instanceof Error ? e.message : "unknown error");
    if (isDriveError(e)) return fail("conflict", STUDENT_STORAGE_MESSAGE);
  }
  if (!ok) return fail("invalid_input", "The uploaded file could not be verified (missing, wrong size, or not a PDF).");

  await db.update(jobFile).set({ uploaded: true, storageFileId: body.storageFileId }).where(eq(jobFile.id, f.id));
  return json({ ok: true });
}
