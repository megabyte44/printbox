import { json } from "@/lib/server/http";
import { CODE_COOKIE, SESSION_COOKIE, clearCookie } from "@/lib/server/session";

export async function POST() {
  const h = new Headers();
  h.append("set-cookie", clearCookie(SESSION_COOKIE));
  h.append("set-cookie", clearCookie(CODE_COOKIE));
  return json({ ok: true }, 200, h);
}
