import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { activeCodeInfo } from "./activation";
import { CODE_COOKIE, SESSION_COOKIE, readCodeCookie, readSessionToken, shopFromSessionToken } from "./session";

/** Server-component guard: the signed-in shop or a redirect to /signin. */
export async function requireShopPage() {
  const jar = await cookies();
  const s = await shopFromSessionToken(jar.get(SESSION_COOKIE)?.value);
  if (!s) redirect("/signin");
  return s;
}

export async function currentCode(db: Parameters<typeof activeCodeInfo>[0], shopId: string) {
  const jar = await cookies();
  const code = readCodeCookie(jar.get(CODE_COOKIE)?.value);
  return code ? activeCodeInfo(db, shopId, code) : null;
}

/** Shop id from the signed session cookie (no DB hit); null when signed out. */
export async function sessionShopId(): Promise<string | null> {
  const jar = await cookies();
  return readSessionToken(jar.get(SESSION_COOKIE)?.value);
}
