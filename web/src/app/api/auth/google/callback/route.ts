import { verifyToken } from "@/lib/crypto";
import { getDb } from "@/lib/db";
import { publicBaseUrl } from "@/lib/env";
import { reconnectGoogle, upsertGoogleShop } from "@/lib/server/accounts";
import { createDriveFolder, driveFolderUsable, exchangeCode, verifyIdToken } from "@/lib/server/google";
import { parseCookie } from "@/lib/server/http";
import { OAUTH_COOKIE, SESSION_COOKIE, sessionCookie, shopFromSessionToken } from "@/lib/server/session";

function go(path: string, cookies: string[] = []): Response {
  const h = new Headers({ location: `${publicBaseUrl()}${path}`, "cache-control": "no-store" });
  for (const c of cookies) h.append("set-cookie", c);
  return new Response(null, { status: 302, headers: h });
}
const clearOauth = `${OAUTH_COOKIE}=; Path=/api/auth/google; Max-Age=0; HttpOnly; SameSite=Lax`;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (mode: string, err: string) =>
    go(`/${mode === "signin" ? "signin" : mode === "reconnect" ? "dashboard/reconnect" : "signup"}?error=${err}`, [clearOauth]);

  const state = verifyToken<{ nonce?: string; mode?: string }>("oauth-state", url.searchParams.get("state") ?? "");
  const pkce = verifyToken<{ nonce?: string; verifier?: string }>("oauth-pkce", parseCookie(req, OAUTH_COOKIE) ?? "");
  const mode = state?.mode ?? "signup";
  if (url.searchParams.get("error")) return back(mode, "denied");
  const code = url.searchParams.get("code");
  if (!code || !state?.nonce || !pkce?.nonce || !pkce.verifier || state.nonce !== pkce.nonce) return back(mode, "expired");

  try {
    const tokens = await exchangeCode(code, pkce.verifier);
    const identity = await verifyIdToken(tokens.idToken, { nonce: state.nonce });
    const db = await getDb();
    if (mode === "reconnect") {
      const current = await shopFromSessionToken(parseCookie(req, SESSION_COOKIE));
      if (!current) return go("/signin", [clearOauth]);
      const r = await reconnectGoogle(db, current.shop, identity, tokens, { usable: driveFolderUsable, make: createDriveFolder });
      if (!r.ok) return back(mode, r.reason);
      return go("/dashboard?reconnected=1", [clearOauth]);
    }
    const shop = await upsertGoogleShop(db, identity, tokens, createDriveFolder);
    // Signed in without ever granting offline access (e.g. a sign-in that skipped consent): ask once more with consent.
    if (!shop.googleRefreshTokenEnc) {
      if (mode === "signin") return go("/api/auth/google/start?mode=signup", [clearOauth]);
      return back(mode, "no_offline");
    }
    return go(shop.setupComplete ? "/dashboard" : "/dashboard/setup", [clearOauth, sessionCookie(shop.id)]);
  } catch (e) {
    console.error("google sign-in failed:", e instanceof Error ? e.message : "unknown error");
    return back(mode, "failed");
  }
}
