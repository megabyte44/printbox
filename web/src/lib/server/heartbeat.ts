import { sql } from "drizzle-orm";
import type { DB } from "@/lib/db";

/**
 * Heartbeat touch that never waits on a row lock: if another transaction holds the row, the touch is
 * skipped (the next poll retries). Table must have `id` and `last_seen_at` columns.
 */
export async function touchLastSeen(db: DB, table: "shop" | "device", id: string, now: Date): Promise<void> {
  const t = sql.identifier(table);
  await db.execute(
    sql`update ${t} set last_seen_at = ${now.toISOString()}::timestamptz where id = ${id} and id in (select id from ${t} where id = ${id} for update skip locked)`,
  );
}
