import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { encrypt, newSlug } from "../crypto";
import { schema, type DB } from "../db";
import type { Shop } from "../db/schema";
import type { GoogleIdentity } from "./google";
import { ringShop } from "./realtime";

const { shop } = schema;

/** Insert a shop with a fresh random slug (retrying on the rare collision). */
export async function createShop(db: DB, v: { name: string; googleSub: string; googleEmail: string | null }): Promise<Shop> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const rows = await db
      .insert(shop)
      .values({ name: v.name, slug: newSlug(), googleSub: v.googleSub, googleEmail: v.googleEmail })
      .onConflictDoNothing() // slug collision (retry) or a concurrent sign-up for the same Google account (adopt it below)
      .returning();
    if (rows[0]) return rows[0];
    const [existing] = await db.select().from(shop).where(eq(shop.googleSub, v.googleSub)).limit(1);
    if (existing) return existing; // a concurrent sign-in created it
  }
  throw new Error("could not allocate a shop address");
}

/**
 * Find the shop for a Google identity or create it; keep the refresh token and Drive folder up to date.
 * `makeFolder` is only called when the shop has no folder yet.
 */
export async function upsertGoogleShop(
  db: DB,
  id: GoogleIdentity,
  tokens: { refreshToken?: string; accessToken: string },
  makeFolder: (accessToken: string) => Promise<string>,
): Promise<Shop> {
  let [s] = await db.select().from(shop).where(eq(shop.googleSub, id.sub)).limit(1);
  if (!s) s = await createShop(db, { name: id.name ? `${id.name}'s print shop` : "My print shop", googleSub: id.sub, googleEmail: id.email });
  const patch: Partial<Shop> = {};
  if (id.email && id.email !== s.googleEmail) patch.googleEmail = id.email;
  if (tokens.refreshToken) {
    patch.googleRefreshTokenEnc = encrypt(tokens.refreshToken);
    if (s.storageStatus === "disconnected") Object.assign(patch, { storageStatus: "ok", storageStatusAt: new Date() });
  }
  if (!s.driveFolderId) patch.driveFolderId = await makeFolder(tokens.accessToken);
  if (Object.keys(patch).length === 0) return s;
  const [row] = await db.update(shop).set(patch).where(eq(shop.id, s.id)).returning();
  ringShop(s.id);
  return row;
}

export type ReconnectResult = { ok: true; shop: Shop } | { ok: false; reason: "wrong_account" | "no_offline" };

/**
 * Re-grant Drive access for an existing shop. Only the SAME Google account (`sub`) may reconnect, so a different
 * account can never take over the shop. Keeps the existing folder when it is still usable, otherwise makes a new one.
 * `folderUsable` / `makeFolder` receive a fresh access token.
 */
export async function reconnectGoogle(
  db: DB,
  s: Shop,
  id: GoogleIdentity,
  tokens: { refreshToken?: string; accessToken: string },
  folder: { usable: (accessToken: string, folderId: string) => Promise<boolean>; make: (accessToken: string) => Promise<string> },
): Promise<ReconnectResult> {
  if (!s.googleSub || s.googleSub !== id.sub) return { ok: false, reason: "wrong_account" };
  if (!tokens.refreshToken) return { ok: false, reason: "no_offline" };
  const keep = s.driveFolderId ? await folder.usable(tokens.accessToken, s.driveFolderId).catch(() => false) : false;
  const [row] = await db
    .update(shop)
    .set({
      googleRefreshTokenEnc: encrypt(tokens.refreshToken),
      driveFolderId: keep ? s.driveFolderId : await folder.make(tokens.accessToken),
      ...(id.email && { googleEmail: id.email }),
      storageStatus: "ok",
      storageStatusAt: new Date(),
      storageCheckedAt: new Date(),
    })
    .where(eq(shop.id, s.id))
    .returning();
  ringShop(s.id);
  return { ok: true, shop: row };
}

export const DEV_SUB = "dev-login";

/** Dev login: a stable local shop that uses local storage. */
export async function devShop(db: DB): Promise<Shop> {
  const [s] = await db.select().from(shop).where(eq(shop.googleSub, DEV_SUB)).limit(1);
  return s ?? createShop(db, { name: "Dev print shop", googleSub: DEV_SUB, googleEmail: "dev@printbox.local" });
}

/** Dev/test only: an isolated test shop (used by e2e so each test starts clean). */
export const newDevShop = (db: DB) => createShop(db, { name: "Dev print shop", googleSub: `dev-${randomUUID()}`, googleEmail: "dev@printbox.local" });
