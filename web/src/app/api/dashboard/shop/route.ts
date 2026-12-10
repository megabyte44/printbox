import { isResponse, json, parseBody } from "@/lib/server/http";
import { requireSession } from "@/lib/server/session";
import { saveShopSettings } from "@/lib/server/dashboard";
import { pricesOf } from "@/lib/server/shops";
import { dashboardShopSchema } from "@/lib/validation";

export async function PATCH(req: Request) {
  const auth = await requireSession(req);
  if (isResponse(auth)) return auth;
  const body = await parseBody(req, dashboardShopSchema);
  if (isResponse(body)) return body;
  const s = await saveShopSettings(auth.db, auth.shop.id, body);
  return json({ ok: true, name: s.name, prices: pricesOf(s) });
}
