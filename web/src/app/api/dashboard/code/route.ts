import { isResponse } from "@/lib/server/http";
import { requireSession } from "@/lib/server/session";
import { issueCodeResponse } from "@/lib/server/dashboard";

export async function POST(req: Request) {
  const auth = await requireSession(req);
  if (isResponse(auth)) return auth;
  return issueCodeResponse(auth.db, auth.shop.id);
}
