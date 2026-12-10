import { eq } from "drizzle-orm";
import { signToken, verifyToken } from "../crypto";
import { getDb, schema, type DB } from "../db";
import type { Shop } from "../db/schema";
import { publicBaseUrl } from "../env";
import { fail, parseCookie } from "./http";

export const SESSION_COOKIE = "pb_session";
export const CODE_COOKIE = "pb_code";
export const OAUTH_COOKIE = "pb_oauth";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const secure = () => publicBaseUrl().startsWith("https://");

function cookie(name: string, value: string, maxAgeSec: number, path = "/"): string {
  return `${name}=${encodeURIComponent(value)}; Path=${path}; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Lax${secure() ? "; Secure" : ""}`;
}

export const sessionCookie = (shopId: string) => cookie(SESSION_COOKIE, signToken("session", { shopId }, SESSION_TTL_MS), SESSION_TTL_MS / 1000);
export const clearCookie = (name: string) => cookie(name, "", 0);

export function readSessionToken(token: string | null | undefined): string | null {
  if (!token) return null;
  const p = verifyToken<{ shopId?: unknown }>("session", token);
  return p && typeof p.shopId === "string" ? p.shopId : null;
}

export async function shopFromSessionToken(token: string | null | undefined): Promise<{ db: DB; shop: Shop } | null> {
  const shopId = readSessionToken(token);
  if (!shopId) return null;
  const db = await getDb();
  const [shop] = await db.select().from(schema.shop).where(eq(schema.shop.id, shopId)).limit(1);
  return shop ? { db, shop } : null;
}

/** Cross-site POST/PATCH guard (belt and braces on top of SameSite=Lax). */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (origin) {
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? new URL(req.url).host;
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  return req.headers.get("sec-fetch-site") !== "cross-site";
}

/** For dashboard route handlers: same-origin check + session. Returns the shop or a ready error response. */
export async function requireSession(req: Request, opts: { mutating?: boolean } = {}): Promise<{ db: DB; shop: Shop } | Response> {
  if (opts.mutating !== false && !sameOrigin(req)) return fail("unauthorized", "Cross-site request blocked");
  const s = await shopFromSessionToken(parseCookie(req, SESSION_COOKIE));
  return s ?? fail("unauthorized", "Please sign in again");
}

/** Short-lived (24 h) copy of the plaintext activation code so the dashboard can keep showing it; the DB stores only a hash. */
export const codeCookie = (code: string, ttlMs: number) => cookie(CODE_COOKIE, signToken("code", { code }, ttlMs), Math.floor(ttlMs / 1000));
export function readCodeCookie(token: string | null | undefined): string | null {
  if (!token) return null;
  const p = verifyToken<{ code?: unknown }>("code", token);
  return p && typeof p.code === "string" ? p.code : null;
}
