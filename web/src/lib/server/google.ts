import { envVar } from "../envVar";
import { createHash, randomBytes } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { publicBaseUrl } from "../env";

export const GOOGLE_SCOPES = "openid email profile https://www.googleapis.com/auth/drive.file";
export const redirectUri = () => `${publicBaseUrl()}/api/auth/google/callback`;

export const googleConfigured = () => Boolean(envVar("GOOGLE_CLIENT_ID") && envVar("GOOGLE_CLIENT_SECRET"));
/** Dev login is offered only when Google is not configured and we're not in production. */
export const devLoginEnabled = () => !envVar("GOOGLE_CLIENT_ID") && process.env.NODE_ENV !== "production";

export const newPkce = () => {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
};

export function authUrl(p: { state: string; nonce: string; challenge: string; prompt: "consent" | "select_account" | "select_account consent"; hint?: string | null }): string {
  const q = new URLSearchParams({
    client_id: envVar("GOOGLE_CLIENT_ID") ?? "",
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: GOOGLE_SCOPES,
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: p.prompt,
    state: p.state,
    nonce: p.nonce,
    code_challenge: p.challenge,
    code_challenge_method: "S256",
    ...(p.hint && { login_hint: p.hint }),
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export interface GoogleTokens {
  accessToken: string;
  refreshToken?: string;
  idToken: string;
}

export async function exchangeCode(code: string, verifier: string): Promise<GoogleTokens> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    signal: AbortSignal.timeout(10_000),
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: envVar("GOOGLE_CLIENT_ID") ?? "",
      client_secret: envVar("GOOGLE_CLIENT_SECRET") ?? "",
      redirect_uri: redirectUri(),
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
  });
  if (!res.ok) throw new Error(`google token exchange failed (${res.status})`);
  const j = (await res.json()) as { access_token?: string; refresh_token?: string; id_token?: string };
  if (!j.access_token || !j.id_token) throw new Error("google token response incomplete");
  return { accessToken: j.access_token, refreshToken: j.refresh_token, idToken: j.id_token };
}

export interface GoogleIdentity {
  sub: string;
  email: string | null;
  name: string | null;
}

let jwks: JWTVerifyGetKey | undefined;

/** Verify signature (Google JWKS), issuer, audience, expiry and nonce. Throws on any failure. */
export async function verifyIdToken(idToken: string, opts: { nonce: string; clientId?: string; keys?: JWTVerifyGetKey }): Promise<GoogleIdentity> {
  const keys = opts.keys ?? (jwks ??= createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs")));
  const { payload } = await jwtVerify(idToken, keys, {
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: opts.clientId ?? envVar("GOOGLE_CLIENT_ID") ?? "",
  });
  if (payload.nonce !== opts.nonce) throw new Error("nonce mismatch");
  if (!payload.sub) throw new Error("missing sub");
  return {
    sub: payload.sub,
    email: typeof payload.email === "string" ? payload.email : null,
    name: typeof payload.name === "string" ? payload.name : null,
  };
}

/** Create the "Printbox" folder (app-created, so visible under drive.file). */
export async function createDriveFolder(accessToken: string): Promise<string> {
  const res = await fetch("https://www.googleapis.com/drive/v3/files?fields=id", {
    method: "POST",
    signal: AbortSignal.timeout(10_000),
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({ name: "Printbox", mimeType: "application/vnd.google-apps.folder" }),
  });
  if (!res.ok) throw new Error(`drive folder creation failed (${res.status})`);
  return ((await res.json()) as { id: string }).id;
}

/** True when the folder exists, is a folder and isn't in the bin. */
export async function driveFolderUsable(accessToken: string, folderId: string): Promise<boolean> {
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,trashed`, {
    headers: { authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return false;
  return !((await res.json()) as { trashed?: boolean }).trashed;
}
