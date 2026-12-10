import { and, eq, isNull, sql } from "drizzle-orm";
import { apiKeyMatches, sha256Hex } from "../crypto";
import { getDb, schema, type DB } from "../db";
import type { Device, Shop } from "../db/schema";
import { HEARTBEAT_MS, publicBaseUrl, storageDriver } from "../env";
import type { Prices } from "../price";
import { fail } from "./http";
import { storageView } from "../storage/errors";
import { withStorage, storageCtx } from "./storageOps";

const { shop, job, jobFile, device } = schema;

export function effectiveStatus(s: Shop): "open" | "paused" | "closed" {
  // A shop whose storage is broken can't take files, so students see it as closed (no technical detail).
  if (s.storageStatus !== "ok") return "closed";
  // Store-and-forward: files wait in the shop's Drive, so the app being offline does not close the shop.
  return s.status === "open" || s.status === "paused" ? s.status : "closed";
}

/**
 * SQL boolean: true while any non-revoked device of the shop has a fresh heartbeat. Informational only; it never
 * blocks orders. Embed in a select as `online: shopOnlineSql()` so it costs no extra round trip.
 * (The heartbeat lives on the device row; `shop.last_seen_at` is no longer written.)
 */
export function shopOnlineSql(now = new Date()) {
  const cutoff = new Date(now.getTime() - HEARTBEAT_MS).toISOString();
  return sql<boolean>`exists (select 1 from "device" where "device"."shop_id" = "shop"."id" and "device"."revoked_at" is null and "device"."last_seen_at" >= ${cutoff}::timestamptz)`;
}

/** Standalone variant for callers that have no query to fold it into. */
export async function shopOnline(db: DB, shopId: string, now = new Date()): Promise<boolean> {
  const [r] = await db.select({ online: shopOnlineSql(now) }).from(shop).where(eq(shop.id, shopId)).limit(1);
  return r?.online === true;
}

export const pricesOf = (s: Shop): Prices => ({
  bwSingleP: s.priceBwSingleP,
  bwDoubleP: s.priceBwDoubleP,
  colorSingleP: s.priceColorSingleP,
  colorDoubleP: s.priceColorDoubleP,
});

export { storageCtx };

/** `{ status, message, fixUrl }` for the merchant API and dashboard. */
export const storageOf = (s: Shop) => storageView(s.storageStatus, publicBaseUrl());

export const publicUrlOf = (s: Shop) => `${publicBaseUrl()}/s/${s.slug}`;

export function merchantShopView(s: Shop) {
  const base = publicBaseUrl();
  return {
    shopId: s.id,
    name: s.name,
    slug: s.slug,
    publicUrl: publicUrlOf(s),
    prices: pricesOf(s),
    status: s.status,
    storageDriver: storageDriver(),
    googleConnected: s.googleRefreshTokenEnc !== null && s.driveFolderId !== null,
    storage: storageOf(s),
    dashboardUrl: `${base}/dashboard`,
    posterUrl: `${base}/dashboard/poster`,
  };
}

const KEY_RE = /^Bearer\s+(pq_[0-9a-f]{40})$/;

/** Look up the shop + device for an `Authorization: Bearer pq_...` header. Revoked devices never match. */
export async function authenticateKey(db: DB, header: string | null): Promise<{ shop: Shop; device: Device; apiKey: string } | null> {
  const m = KEY_RE.exec(header ?? "");
  if (!m) return null;
  const hash = sha256Hex(m[1]);
  const [row] = await db
    .select({ device, shop })
    .from(device)
    .innerJoin(shop, eq(shop.id, device.shopId))
    .where(and(eq(device.apiKeyHash, hash), isNull(device.revokedAt)))
    .limit(1);
  // The lookup is by hash; the constant-time check guards against any timing side channel on the compare itself.
  if (!row || !apiKeyMatches(m[1], row.device.apiKeyHash)) return null;
  return { shop: row.shop, device: row.device, apiKey: m[1] };
}

/** Authenticate the merchant app. Returns the shop + device, or a 401 response. */
export async function requireMerchant(req: Request): Promise<{ db: DB; shop: Shop; device: Device; apiKey: string } | Response> {
  const db = await getDb();
  const a = await authenticateKey(db, req.headers.get("authorization"));
  if (!a) return fail("unauthorized", "Missing or invalid API key");
  return { db, ...a };
}

/** Delete stored files for a job; marks each file deleted on success. Failures are logged and left for retry. */
export async function deleteJobFiles(db: DB, s: Shop, jobId: string): Promise<void> {
  const files = await db.select().from(jobFile).where(eq(jobFile.jobId, jobId));
  for (const f of files) {
    if (f.deleted) continue;
    try {
      const fid = f.storageFileId;
      // A successful delete says nothing about uploads (e.g. Drive full), so it never flips the status back to ok.
      if (fid) await withStorage(db, s, (d, ctx) => d.delete(ctx, fid), { markOk: false });
      await db.update(jobFile).set({ deleted: true }).where(eq(jobFile.id, f.id));
    } catch (e) {
      console.error(`failed to delete stored file for job ${jobId}:`, e instanceof Error ? e.message : "unknown error");
    }
  }
}

export { shop, job, jobFile, device };
