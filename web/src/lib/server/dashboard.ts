import { eq } from "drizzle-orm";
import { schema, type DB } from "../db";
import type { Shop } from "../db/schema";
import type { z } from "zod";
import type { dashboardShopSchema } from "../validation";
import { createActivationCode } from "./activation";
import { codeCookie } from "./session";
import { json } from "./http";
import { ringShop } from "./realtime";

/** Apply name/price edits from the dashboard or the setup page. */
export async function saveShopSettings(db: DB, shopId: string, body: z.infer<typeof dashboardShopSchema>, extra: Partial<Shop> = {}): Promise<Shop> {
  const p = body.prices;
  const [row] = await db
    .update(schema.shop)
    .set({
      ...(body.name !== undefined && { name: body.name }),
      ...(p && { priceBwSingleP: p.bwSingleP, priceBwDoubleP: p.bwDoubleP, priceColorSingleP: p.colorSingleP, priceColorDoubleP: p.colorDoubleP }),
      ...extra,
    })
    .where(eq(schema.shop.id, shopId))
    .returning();
  ringShop(shopId);
  return row;
}

/** Issue a new code (older unused ones stop working) and answer with it plus the cookie that lets the dashboard re-show it. */
export async function issueCodeResponse(db: DB, shopId: string, extra: Record<string, unknown> = {}): Promise<Response> {
  const { code, expiresAt } = await createActivationCode(db, shopId);
  return json({ ok: true, code, expiresAt: expiresAt.toISOString(), ...extra }, 200, {
    "set-cookie": codeCookie(code, expiresAt.getTime() - Date.now()),
  });
}
