import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { newStatusKey } from "@/lib/crypto";
import { getDb, schema } from "@/lib/db";
import { MAX_FILE_BYTES, UPLOAD_TTL_MS, publicBaseUrl, uploadMode } from "@/lib/env";
import { parsePageRange } from "@/lib/pageRange";
import { computePrice } from "@/lib/price";
import { fail, isResponse, json, parseBody, parseCookie } from "@/lib/server/http";
import { hashIp, jobRateLimited, RATE_LIMIT_MESSAGE, requestIp } from "@/lib/server/rateLimit";
import { effectiveStatus, pricesOf } from "@/lib/server/shops";
import { withStorage } from "@/lib/server/storageOps";
import { STUDENT_STORAGE_MESSAGE, isDriveError } from "@/lib/storage/errors";
import { createJobSchema } from "@/lib/validation";
import { withMetrics } from "@/lib/server/metrics";

type Ctx = { params: Promise<{ slug: string }> };
const { shop, job, jobFile, blockedClient } = schema;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function handle(req: Request, { params }: Ctx) {
  const { slug } = await params;
  const body = await parseBody(req, createJobSchema);
  if (isResponse(body)) return body;

  const db = await getDb();
  const [s] = await db.select().from(shop).where(eq(shop.slug, slug)).limit(1);
  if (!s) return fail("not_found", "Shop not found");

  const eff = effectiveStatus(s);
  if (eff === "paused") return fail("shop_paused", "This shop has paused new orders. Please try again shortly.");
  if (eff === "closed") return fail("shop_closed", s.storageStatus !== "ok" ? STUDENT_STORAGE_MESSAGE : "This shop is closed right now.");

  const cookieId = parseCookie(req, "pq_client");
  const clientId = cookieId && UUID.test(cookieId) ? cookieId : randomUUID();
  const ip = requestIp(req);
  const ipHash = ip ? hashIp(ip) : null;
  // Independent checks run together; the blocked answer still takes precedence over rate limiting.
  const [[blocked], limited] = await Promise.all([
    db
      .select()
      .from(blockedClient)
      .where(and(eq(blockedClient.shopId, s.id), eq(blockedClient.clientId, clientId)))
      .limit(1),
    jobRateLimited(db, s.id, clientId, ipHash),
  ]);
  if (blocked) return fail("blocked", "You can't place orders at this shop.");
  if (limited) {
    return fail("rate_limited", RATE_LIMIT_MESSAGE, { "retry-after": "600" });
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + UPLOAD_TTL_MS);
  const fileRows: (typeof jobFile.$inferInsert & { id: string })[] = [];
  for (const f of body.files) {
    if (f.size > MAX_FILE_BYTES) return fail("too_large", `${f.name} is larger than 50 MB.`);
    if (!/\.pdf$/i.test(f.name)) return fail("invalid_input", `${f.name} is not a PDF.`);
    const r = parsePageRange(f.pageRange, f.pages);
    if (!r.ok) return fail("invalid_input", `${f.name}: ${r.error}`);
    fileRows.push({
      id: randomUUID(),
      jobId: "",
      name: f.name,
      sizeBytes: f.size,
      pages: f.pages,
      pageRange: f.pageRange?.trim() || null,
      selectedPages: r.selected,
      uploadExpiresAt: expiresAt,
    });
  }

  const priceP = computePrice(pricesOf(s), {
    copies: body.copies,
    color: body.color,
    duplex: body.duplex,
    selectedPages: fileRows.map((f) => f.selectedPages),
  });

  const uploadUrls: string[] = [];
  try {
    // One external call per file, issued together (results keep file order).
    const sessions = await Promise.all(
      fileRows.map((f) => withStorage(db, s, (d, ctx) => d.createUploadSession(ctx, { fileRef: f.id, name: f.name, size: f.sizeBytes }))),
    );
    for (const { uploadUrl } of sessions) uploadUrls.push(uploadUrl);
  } catch (e) {
    console.error("upload session failed:", e instanceof Error ? e.message : "unknown error");
    // Students never see technical detail. If the failure changed the shop's health it is already marked and shows as closed.
    return fail("shop_closed", isDriveError(e) || s.storageStatus !== "ok" ? STUDENT_STORAGE_MESSAGE : "This shop can't accept uploads right now. Please ask at the counter.");
  }
  fileRows.forEach((f, i) => (f.uploadUrl = uploadUrls[i]));

  const jobId = randomUUID();
  const statusKey = newStatusKey();
  await db.transaction(async (tx) => {
    await tx.insert(job).values({
      id: jobId,
      shopId: s.id,
      statusKey,
      clientId,
      ipHash,
      studentName: body.studentName,
      message: body.message || null,
      copies: body.copies,
      color: body.color,
      duplex: body.duplex,
      priceP,
      status: "pending_upload",
      createdAt: now,
      updatedAt: now,
    });
    await tx.insert(jobFile).values(fileRows.map((f) => ({ ...f, jobId })));
  });

  const secure = publicBaseUrl().startsWith("https://") ? "; Secure" : "";
  const headers =
    cookieId === clientId
      ? undefined
      : { "set-cookie": `pq_client=${clientId}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure}` };
  return json(
    {
      jobId,
      statusKey,
      priceP,
      // `uploadUrl` is the direct (browser -> storage) session; `relayUrl` is our same-origin fallback. `uploadMode` tells
      // the browser which to use (auto = try direct, fall back to relay).
      uploadMode: uploadMode(),
      files: fileRows.map((f, i) => ({
        fileId: f.id,
        uploadUrl: uploadUrls[i],
        relayUrl: `/api/upload-relay/${f.id}?statusKey=${statusKey}`,
        expiresAt: expiresAt.toISOString(),
      })),
    },
    201,
    headers,
  );
}

export const POST = withMetrics("shops.jobs.create", handle);
