import { safeEqual } from "@/lib/crypto";
import { getDb } from "@/lib/db";
import { fail, json } from "@/lib/server/http";
import { runMaintenance } from "@/lib/server/maintenance";

export const maxDuration = 60;

export async function GET(req: Request) {
  // Vercel's own cron sends the plain CRON_SECRET; accept either that or the PB_ one.
  const secrets = [process.env.PB_CRON_SECRET, process.env.CRON_SECRET].filter((s): s is string => Boolean(s));
  const given = /^Bearer (.+)$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!given || !secrets.some((s) => safeEqual(given, s))) return fail("unauthorized", "Unauthorized");

  const db = await getDb();
  const { storageChecked, ...rest } = await runMaintenance(db);
  return json({ expired: rest.expired, purged: rest.purged, retried: rest.retried, ...(storageChecked > 0 && { storageChecked }) });
}
