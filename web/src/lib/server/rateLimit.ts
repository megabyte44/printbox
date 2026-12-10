import { envVar } from "../envVar";
import { createHash } from "node:crypto";
import { and, eq, gt, or, sql } from "drizzle-orm";
import type { DB } from "../db";
import { schema } from "../db";
import { RATE_LIMIT_CLIENT_PER_HOUR, RATE_LIMIT_IP_PER_HOUR } from "../env";

const { job } = schema;
const HOUR = 3_600_000;

export const RATE_LIMIT_MESSAGE = "You've sent a lot of orders in the last hour. Please wait a little and try again, or ask at the counter.";

/** Best-effort requester IP (Vercel and most proxies set x-forwarded-for / x-real-ip). */
export function requestIp(req: Request): string | null {
  const xff = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return xff || req.headers.get("x-real-ip")?.trim() || null;
}

/** Salted hash so raw IPs are never stored. */
export function hashIp(ip: string): string {
  const salt = envVar("TOKEN_ENC_KEY") ?? "printbox";
  return createHash("sha256").update(`${salt}|ip|${ip}`).digest("hex").slice(0, 32);
}

/** DB-counted limits: per client and per IP, per shop, in the last hour. Returns true when the request must be refused. */
export async function jobRateLimited(db: DB, shopId: string, clientId: string, ipHash: string | null, now = Date.now()): Promise<boolean> {
  const since = new Date(now - HOUR);
  // Both counters in one statement.
  const [r] = await db
    .select({
      byClient: sql<number>`count(*) filter (where ${job.clientId} = ${clientId})::int`,
      byIp: ipHash ? sql<number>`count(*) filter (where ${job.ipHash} = ${ipHash})::int` : sql<number>`0`,
    })
    .from(job)
    .where(and(eq(job.shopId, shopId), gt(job.createdAt, since), ipHash ? or(eq(job.clientId, clientId), eq(job.ipHash, ipHash)) : eq(job.clientId, clientId)));
  if ((r?.byClient ?? 0) >= RATE_LIMIT_CLIENT_PER_HOUR) return true;
  if (ipHash && (r?.byIp ?? 0) >= RATE_LIMIT_IP_PER_HOUR) return true;
  return false;
}
