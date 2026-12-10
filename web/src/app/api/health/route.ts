import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";
const TIMEOUT_MS = 5000;
const headers = { "cache-control": "no-store" };

/** Liveness + DB check for the uptime monitor. No auth, no secrets. */
export async function GET() {
  const t0 = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, rej) => {
      timer = setTimeout(() => rej(new Error("timeout")), TIMEOUT_MS);
    });
    await Promise.race([getDb().then((db) => db.execute(sql`select 1`)), timeout]);
    return Response.json({ ok: true, dbMs: Date.now() - t0 }, { headers });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers });
  } finally {
    clearTimeout(timer);
  }
}
