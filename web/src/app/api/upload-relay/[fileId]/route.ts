import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { RELAY_CHUNK_BYTES } from "@/lib/env";
import { fail, json } from "@/lib/server/http";
import { setStorageStatus, storageCtx } from "@/lib/server/storageOps";
import { getStorage } from "@/lib/storage";
import { STUDENT_STORAGE_MESSAGE, isDriveError } from "@/lib/storage/errors";
import { uuidSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ fileId: string }> };
const { shop, job, jobFile } = schema;

/**
 * Upload relay (fallback when the browser can't reach Drive directly). Same resumable semantics as Drive's session URI:
 * `PUT` with `Content-Range: bytes a-b/total` (or `bytes * /total` to query the offset); the chunk (<= 4 MiB, Vercel's
 * body limit) is forwarded to the session URI stored on `job_file.upload_url`. The client never supplies a target URL.
 */
export async function PUT(req: Request, { params }: Ctx) {
  const { fileId } = await params;
  const statusKey = new URL(req.url).searchParams.get("statusKey") ?? "";
  if (!uuidSchema.safeParse(fileId).success || !statusKey) return fail("not_found", "Not found");

  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > RELAY_CHUNK_BYTES) return fail("too_large", "Chunk is too large for the relay.");

  const db = await getDb();
  const [row] = await db
    .select({ f: jobFile, j: job })
    .from(jobFile)
    .innerJoin(job, eq(job.id, jobFile.jobId))
    .where(and(eq(jobFile.id, fileId), eq(job.statusKey, statusKey)))
    .limit(1);
  if (!row) return fail("not_found", "Not found");
  const { f, j } = row;
  if (f.uploaded && f.storageFileId) return json({ id: f.storageFileId }, 200);
  if (j.status !== "pending_upload" || !f.uploadUrl) return fail("conflict", "This order can no longer accept files.");
  if (Date.now() > f.uploadExpiresAt.getTime()) return fail("expired", "The upload window has expired. Please start again.");

  const cr = /^bytes (?:\*|(\d+)-(\d+))\/(\d+)$/.exec(req.headers.get("content-range") ?? "");
  if (!cr || Number(cr[3]) !== f.sizeBytes) return fail("invalid_input", "Invalid Content-Range");
  const body = Buffer.from(await req.arrayBuffer());
  if (body.length > RELAY_CHUNK_BYTES) return fail("too_large", "Chunk is too large for the relay.");
  if (cr[1] !== undefined && body.length !== Number(cr[2]) - Number(cr[1]) + 1) return fail("invalid_input", "Body length does not match Content-Range");

  const [s] = await db.select().from(shop).where(eq(shop.id, j.shopId)).limit(1);
  if (!s) return fail("not_found", "Not found");

  try {
    const r = await getStorage().relayChunk(storageCtx(s), f.uploadUrl, { contentRange: req.headers.get("content-range")!, body });
    const headers = new Headers({ "cache-control": "no-store" });
    if (r.range) headers.set("range", r.range);
    if (r.text) headers.set("content-type", "application/json");
    return new Response(r.text || null, { status: r.status, headers });
  } catch (e) {
    if (isDriveError(e) && e.kind === "drive_full") {
      await setStorageStatus(db, s, "drive_full");
      return fail("conflict", STUDENT_STORAGE_MESSAGE);
    }
    console.error("relay failed:", e instanceof Error ? e.message : "unknown error");
    // 502 makes the browser back off and resume, exactly like a Drive 5xx.
    return json({ error: "conflict", message: "Upload relay could not reach storage. Retrying." }, 502);
  }
}
