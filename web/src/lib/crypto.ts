import { envVar } from "@/lib/envVar";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

/** Fixed key used only when TOKEN_ENC_KEY is unset outside production (local dev), so sessions work out of the box. */
const DEV_KEY = createHash("sha256").update("printbox-dev-only-key").digest();

function encKey(): Buffer {
  const b64 = envVar("TOKEN_ENC_KEY");
  if (!b64) {
    if (process.env.NODE_ENV !== "production") return DEV_KEY;
    throw new Error("TOKEN_ENC_KEY is not set");
  }
  const key = Buffer.from(b64, "base64");
  if (key.length !== 32) throw new Error("TOKEN_ENC_KEY must be 32 bytes, base64 encoded");
  return key;
}

/** AES-256-GCM. Output: base64url(iv).base64url(tag).base64url(ciphertext) */
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", encKey(), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), ct].map((b) => b.toString("base64url")).join(".");
}

export function decrypt(payload: string): string {
  const [iv, tag, ct] = payload.split(".").map((p) => Buffer.from(p, "base64url"));
  if (!iv || !tag || !ct) throw new Error("malformed ciphertext");
  const d = createDecipheriv("aes-256-gcm", encKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]).toString("utf8");
}

function sign(body: string): string {
  return createHmac("sha256", encKey()).update(`pq-oauth-state:${body}`).digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** Signed OAuth state bound to a shop, valid for 10 minutes. */
export function signState(shopId: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ shopId, exp: now + 10 * 60 * 1000 })).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function verifyState(state: string, now = Date.now()): string | null {
  const [body, sig] = state.split(".");
  if (!body || !sig || !safeEqual(sig, sign(body))) return null;
  try {
    const { shopId, exp } = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { shopId?: unknown; exp?: unknown };
    if (typeof shopId !== "string" || typeof exp !== "number" || exp < now) return null;
    return shopId;
  } catch {
    return null;
  }
}

/** Generic HMAC-signed token: `base64url(json).sig`, bound to a purpose string and an expiry. */
export function signToken(purpose: string, payload: Record<string, unknown>, ttlMs: number, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: now + ttlMs })).toString("base64url");
  const sig = createHmac("sha256", encKey()).update(`pb-token:${purpose}:${body}`).digest("base64url");
  return `${body}.${sig}`;
}

export function verifyToken<T extends Record<string, unknown>>(purpose: string, token: string, now = Date.now()): (T & { exp: number }) | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const want = createHmac("sha256", encKey()).update(`pb-token:${purpose}:${body}`).digest("base64url");
  if (!safeEqual(sig, want)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T & { exp?: unknown };
    return typeof p.exp === "number" && p.exp >= now ? (p as T & { exp: number }) : null;
  } catch {
    return null;
  }
}

export const sha256Hex = (s: string) => createHash("sha256").update(s).digest("hex");
export const newApiKey = () => `pq_${randomBytes(20).toString("hex")}`;
export const newStatusKey = () => randomBytes(16).toString("hex");

export function newSlug(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (let i = 0; i < 8; i++) s += chars[randomInt(chars.length)];
  return s;
}

/** Constant-time comparison of an API key against a stored sha256 hex hash. */
export function apiKeyMatches(apiKey: string, hash: string): boolean {
  return safeEqual(sha256Hex(apiKey), hash);
}

/** First 32 hex chars of HMAC-SHA256(TOKEN_ENC_KEY, message). Used to derive unguessable realtime topic names. */
export const hmacHex32 = (message: string) => createHmac("sha256", encKey()).update(message).digest("hex").slice(0, 32);
