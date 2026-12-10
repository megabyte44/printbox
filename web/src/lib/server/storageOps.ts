import { and, eq } from "drizzle-orm";
import type { DB } from "../db";
import { schema } from "../db";
import type { Shop } from "../db/schema";
import { storageDriver } from "../env";
import { DriveError, isDriveError, statusForFailure, type StorageStatus } from "../storage/errors";
import { ringShop } from "./realtime";
import { getStorage } from "../storage";
import type { ShopStorageCtx, StorageDriver } from "../storage/types";

const { shop } = schema;

export const storageCtx = (s: Pick<Shop, "id" | "googleRefreshTokenEnc" | "driveFolderId">): ShopStorageCtx => ({
  id: s.id,
  googleRefreshTokenEnc: s.googleRefreshTokenEnc,
  driveFolderId: s.driveFolderId,
});

/** Persist a status change (no-op when unchanged). Also updates the in-memory row so one request writes at most once. */
export async function setStorageStatus(db: DB, s: Pick<Shop, "id" | "storageStatus">, status: StorageStatus): Promise<void> {
  if (s.storageStatus === status) return;
  await db.update(shop).set({ storageStatus: status, storageStatusAt: new Date() }).where(eq(shop.id, s.id));
  s.storageStatus = status;
  ringShop(s.id);
}

/**
 * Run a storage operation for a shop with health tracking and folder self-heal:
 *  - folder missing/trashed -> create a new folder, store its id, retry once (invisible to students and the merchant)
 *  - invalid_grant -> `disconnected`, storage quota -> `drive_full`, persistent 5xx/network -> `error`
 *  - any success -> `ok`
 * Errors are rethrown as DriveError so callers can show a safe message.
 */
export async function withStorage<T>(db: DB, s: Shop, op: (driver: StorageDriver, ctx: ShopStorageCtx) => Promise<T>, opts: { markOk?: boolean } = {}): Promise<T> {
  const driver = getStorage();
  let ctx = storageCtx(s);
  const run = async () => {
    try {
      return await op(driver, ctx);
    } catch (e) {
      if (!(isDriveError(e) && e.kind === "folder_missing" && storageDriver() === "gdrive")) throw e;
      const created = await driver.createFolder(ctx);
      // Concurrent requests may both heal; the first writer wins and the others adopt its folder.
      const [won] = await db
        .update(shop)
        .set({ driveFolderId: created })
        .where(and(eq(shop.id, s.id), ctx.driveFolderId ? eq(shop.driveFolderId, ctx.driveFolderId) : undefined))
        .returning({ id: shop.id });
      let folder = created;
      if (!won) {
        const [cur] = await db.select({ f: shop.driveFolderId }).from(shop).where(eq(shop.id, s.id)).limit(1);
        folder = cur?.f ?? created;
      }
      s.driveFolderId = folder;
      ctx = { ...ctx, driveFolderId: folder };
      console.warn(`storage: recreated missing Drive folder for shop ${s.id}`);
      return await op(driver, ctx);
    }
  };
  try {
    const out = await run();
    if (opts.markOk !== false) await setStorageStatus(db, s, "ok");
    return out;
  } catch (e) {
    if (isDriveError(e)) {
      // Unclassified errors (e.g. one bad request) must not close the shop; they just fail that call.
      if (e.kind !== "other" && e.kind !== "auth") await setStorageStatus(db, s, statusForFailure(e.kind));
    }
    throw e;
  }
}

/** Run the health probe for one shop and record the result. Returns the resulting status. */
export async function checkShopStorage(db: DB, s: Shop, opts: { quick?: boolean } = {}): Promise<StorageStatus> {
  let result: StorageStatus = "ok";
  try {
    await withStorage(db, s, (d, ctx) => d.check(ctx, opts));
  } catch (e) {
    result = isDriveError(e) ? statusForFailure(e.kind) : "error";
    if (!isDriveError(e)) console.error("storage check failed:", e instanceof Error ? e.message : "unknown error");
    await setStorageStatus(db, s, result); // a failed health probe is always worth recording
  }
  await db.update(shop).set({ storageCheckedAt: new Date() }).where(eq(shop.id, s.id));
  return result;
}

export { DriveError };
