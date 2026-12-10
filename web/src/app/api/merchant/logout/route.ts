import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { isResponse, json } from "@/lib/server/http";
import { ringShop } from "@/lib/server/realtime";
import { requireMerchant } from "@/lib/server/shops";

/** The app signs out: revoke this device's key and (best effort) close the shop. */
export async function POST(req: Request) {
  const auth = await requireMerchant(req);
  if (isResponse(auth)) return auth;
  await auth.db.update(schema.device).set({ revokedAt: new Date() }).where(eq(schema.device.id, auth.device.id));
  try {
    await auth.db.update(schema.shop).set({ status: "closed" }).where(eq(schema.shop.id, auth.shop.id));
  } catch {
    /* best effort */
  }
  ringShop(auth.shop.id);
  return json({ ok: true });
}
