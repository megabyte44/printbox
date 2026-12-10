import { normalizeCode } from "@/lib/activation";
import { getDb } from "@/lib/db";
import { redeemCode } from "@/lib/server/activation";
import { fail, isResponse, json, parseBody } from "@/lib/server/http";
import { merchantShopView } from "@/lib/server/shops";
import { schema } from "@/lib/db";
import { eq } from "drizzle-orm";
import { activateSchema } from "@/lib/validation";

export async function POST(req: Request) {
  const body = await parseBody(req, activateSchema);
  if (isResponse(body)) return body;
  const code = normalizeCode(body.code);
  if (!code) return fail("invalid_input", "Codes look like 7K3Q-9M2D. Check it on your Printbox dashboard.");

  const db = await getDb();
  const r = await redeemCode(db, code, body.deviceName || "Shop computer");
  if (!r) return fail("not_found", "That code isn't right. Check it on your Printbox dashboard.");
  const [s] = await db.select().from(schema.shop).where(eq(schema.shop.id, r.shopId)).limit(1);
  return json({ apiKey: r.apiKey, shop: merchantShopView(s) });
}
