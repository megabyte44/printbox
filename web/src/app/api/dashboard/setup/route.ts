import { isResponse, parseBody } from "@/lib/server/http";
import { requireSession } from "@/lib/server/session";
import { issueCodeResponse, saveShopSettings } from "@/lib/server/dashboard";
import { setupSchema } from "@/lib/validation";

export async function POST(req: Request) {
  const auth = await requireSession(req);
  if (isResponse(auth)) return auth;
  const body = await parseBody(req, setupSchema);
  if (isResponse(body)) return body;
  await saveShopSettings(auth.db, auth.shop.id, body, { setupComplete: true });
  return issueCodeResponse(auth.db, auth.shop.id, { next: "/dashboard" });
}
