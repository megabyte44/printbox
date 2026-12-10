export const fileSize = (n: number) =>
  n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Wait estimate: ~2 minutes per order ahead (DESIGN.md). */
export function waitLabel(ahead: number): string {
  if (ahead <= 0) return "No wait right now";
  return `${ahead} ahead of you · ~${ahead * 2} min`;
}

/** Turns the lib's technical page-range errors into plain, actionable ones. */
export function friendlyRangeError(error: string, total: number): string {
  if (/beyond the last page/.test(error)) return `Pages go from 1 to ${total}`;
  return `Type pages like 1-3, 5 (pages go from 1 to ${total})`;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function timeAgo(then: Date, now = new Date()): string {
  const s = Math.max(0, Math.round((now.getTime() - then.getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  return `${d} ${d === 1 ? "day" : "days"} ago`;
}
