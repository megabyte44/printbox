/** Start of the current Asia/Kolkata day (fixed UTC+05:30, no DST) and of the next one, as UTC instants. */
export function istDayBounds(now = new Date()): { start: Date; end: Date } {
  const OFFSET = 330 * 60_000;
  const local = now.getTime() + OFFSET;
  const startLocal = local - (((local % 86_400_000) + 86_400_000) % 86_400_000);
  return { start: new Date(startLocal - OFFSET), end: new Date(startLocal + 86_400_000 - OFFSET) };
}
