import { createHash, randomInt } from "node:crypto";

/** No 0/O/1/I/L: easy to read off a screen and type on a keyboard. */
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const CODE_LENGTH = 8;
export const CODE_TTL_MS = 24 * 60 * 60 * 1000;

/** Random code like `7K3Q-9M2D`. */
export function generateCode(): string {
  let raw = "";
  for (let i = 0; i < CODE_LENGTH; i++) raw += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return formatCode(raw);
}

export const formatCode = (normalized: string) => `${normalized.slice(0, 4)}-${normalized.slice(4)}`;

/** Uppercase, strip spaces and dashes. Returns null unless exactly 8 characters from the alphabet remain. */
export function normalizeCode(input: string): string | null {
  const n = input.toUpperCase().replace(/[\s-]+/g, "");
  if (n.length !== CODE_LENGTH) return null;
  for (const ch of n) if (!CODE_ALPHABET.includes(ch)) return null;
  return n;
}

/** sha256 hex of the normalized code. Only this is ever stored. */
export const hashCode = (normalized: string) => createHash("sha256").update(normalized).digest("hex");

export const codeExpiry = (now: Date) => new Date(now.getTime() + CODE_TTL_MS);

/** A code is redeemable while unused and before its expiry instant. */
export function isRedeemable(c: { expiresAt: Date; usedAt: Date | null }, now: Date): boolean {
  return c.usedAt === null && c.expiresAt.getTime() > now.getTime();
}

/** "23 h", "45 min" style remaining time for the dashboard. */
export function expiresInLabel(expiresAt: Date, now: Date): string {
  const ms = expiresAt.getTime() - now.getTime();
  if (ms <= 0) return "expired";
  const min = Math.ceil(ms / 60_000);
  if (min >= 60) return `${Math.floor(min / 60)} h`;
  return `${min} min`;
}
