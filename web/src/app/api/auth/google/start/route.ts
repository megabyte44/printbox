import { randomBytes } from "node:crypto";
import { signToken } from "@/lib/crypto";
import { authUrl, googleConfigured, newPkce } from "@/lib/server/google";
import { OAUTH_COOKIE, SESSION_COOKIE, shopFromSessionToken } from "@/lib/server/session";
import { parseCookie } from "@/lib/server/http";
import { publicBaseUrl } from "@/lib/env";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const m = url.searchParams.get("mode");
  const mode = m === "signin" ? "signin" : m === "reconnect" ? "reconnect" : "signup";
  const existing = await shopFromSessionToken(parseCookie(req, SESSION_COOKIE));
  if (mode === "reconnect" && !existing) return Response.redirect(`${publicBaseUrl()}/signin`, 302);
  if (!googleConfigured()) return Response.redirect(`${publicBaseUrl()}/${mode === "reconnect" ? "dashboard/reconnect" : mode}?error=not_configured`, 302);

  const nonce = randomBytes(16).toString("hex");
  const { verifier, challenge } = newPkce();
  const state = signToken("oauth-state", { nonce, mode }, 10 * 60 * 1000);

  // Consent (which is what yields a refresh token) for sign-ups and for shops that don't have one yet.
  const prompt = mode === "reconnect" ? "select_account consent" : mode === "signup" || !existing?.shop.googleRefreshTokenEnc ? "consent" : "select_account";
  const hint = mode === "reconnect" ? existing?.shop.googleEmail : null;

  const secure = publicBaseUrl().startsWith("https://") ? "; Secure" : "";
  const cookie = signToken("oauth-pkce", { nonce, verifier }, 10 * 60 * 1000);
  return new Response(null, {
    status: 302,
    headers: {
      location: authUrl({ state, nonce, challenge, prompt, hint }),
      "set-cookie": `${OAUTH_COOKIE}=${encodeURIComponent(cookie)}; Path=/api/auth/google; Max-Age=600; HttpOnly; SameSite=Lax${secure}`,
      "cache-control": "no-store",
    },
  });
}
