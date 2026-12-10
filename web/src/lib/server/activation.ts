import { and, eq, gt, isNull } from "drizzle-orm";
import { codeExpiry, formatCode, generateCode, hashCode, normalizeCode } from "../activation";
import { newApiKey, sha256Hex } from "../crypto";
import { schema, type DB } from "../db";

const { activationCode, device } = schema;

/** Create a fresh code for the shop; every older unused code stops working. Returns the plaintext once. */
export async function createActivationCode(db: DB, shopId: string, now = new Date()): Promise<{ code: string; expiresAt: Date }> {
  const code = generateCode();
  const expiresAt = codeExpiry(now);
  await db.transaction(async (tx) => {
    await tx.delete(activationCode).where(and(eq(activationCode.shopId, shopId), isNull(activationCode.usedAt)));
    await tx.insert(activationCode).values({ shopId, codeHash: hashCode(normalizeCode(code)!), expiresAt, createdAt: now });
  });
  return { code, expiresAt };
}

/** Is the (display) code still redeemable? Used by the dashboard to decide what to show. */
export async function activeCodeInfo(db: DB, shopId: string, code: string, now = new Date()): Promise<{ code: string; expiresAt: Date } | null> {
  const n = normalizeCode(code);
  if (!n) return null;
  const [row] = await db
    .select()
    .from(activationCode)
    .where(and(eq(activationCode.shopId, shopId), eq(activationCode.codeHash, hashCode(n)), isNull(activationCode.usedAt)))
    .limit(1);
  return row && row.expiresAt.getTime() > now.getTime() ? { code: formatCode(n), expiresAt: row.expiresAt } : null;
}

export type Redeemed = { apiKey: string; shopId: string; deviceId: string };

/**
 * Redeem a normalized code. Single use: the conditional UPDATE is the atomic gate, so two racing requests
 * cannot both succeed. Returns null for unknown, used and expired codes alike.
 */
export async function redeemCode(db: DB, normalized: string, deviceName: string, now = new Date()): Promise<Redeemed | null> {
  return db.transaction(async (tx) => {
    const claimed = await tx
      .update(activationCode)
      .set({ usedAt: now })
      .where(and(eq(activationCode.codeHash, hashCode(normalized)), isNull(activationCode.usedAt), gt(activationCode.expiresAt, now)))
      .returning();
    const c = claimed[0];
    if (!c) return null;
    const apiKey = newApiKey();
    const [d] = await tx
      .insert(device)
      .values({ shopId: c.shopId, name: deviceName, apiKeyHash: sha256Hex(apiKey), createdAt: now })
      .returning({ id: device.id });
    await tx.update(activationCode).set({ usedByDeviceId: d.id }).where(eq(activationCode.id, c.id));
    return { apiKey, shopId: c.shopId, deviceId: d.id };
  });
}
