import { eq } from "drizzle-orm";
import { schema } from "@/lib/db";
import { isResponse, json, parseBody } from "@/lib/server/http";
import { ringShop, shopRealtime } from "@/lib/server/realtime";
import { merchantShopView, requireMerchant } from "@/lib/server/shops";
import { patchShopSchema } from "@/lib/validation";

export async function GET(req: Request) {
  const auth = await requireMerchant(req);
  if (isResponse(auth)) return auth;
  return json({ ...merchantShopView(auth.shop), realtime: shopRealtime(auth.shop.id) });
}

export async function PATCH(req: Request) {
  const auth = await requireMerchant(req);
  if (isResponse(auth)) return auth;
  const body = await parseBody(req, patchShopSchema);
  if (isResponse(body)) return body;

  const p = body.prices ?? {};
  const [row] = await auth.db
    .update(schema.shop)
    .set({
      ...(body.name !== undefined && { name: body.name }),
      ...(p.bwSingleP !== undefined && { priceBwSingleP: p.bwSingleP }),
      ...(p.bwDoubleP !== undefined && { priceBwDoubleP: p.bwDoubleP }),
      ...(p.colorSingleP !== undefined && { priceColorSingleP: p.colorSingleP }),
      ...(p.colorDoubleP !== undefined && { priceColorDoubleP: p.colorDoubleP }),
      ...(body.status !== undefined && { status: body.status }),
    })
    .where(eq(schema.shop.id, auth.shop.id))
    .returning();
  ringShop(auth.shop.id);
  return json({ ...merchantShopView(row), realtime: shopRealtime(auth.shop.id) });
}
