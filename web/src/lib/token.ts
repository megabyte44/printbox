const IST_OFFSET_MS = 330 * 60 * 1000;

/** Shop-local (Asia/Kolkata, no DST) calendar date as YYYY-MM-DD. */
export function istDate(now: Date): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 1-based day of year in Asia/Kolkata. */
export function istDayOfYear(now: Date): number {
  const d = new Date(now.getTime() + IST_OFFSET_MS);
  const start = Date.UTC(d.getUTCFullYear(), 0, 1);
  const today = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.round((today - start) / 86_400_000) + 1;
}

export function tokenLetter(now: Date): string {
  return "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[istDayOfYear(now) % 26];
}

export function formatToken(now: Date, n: number): string {
  return `${tokenLetter(now)}-${n}`;
}
