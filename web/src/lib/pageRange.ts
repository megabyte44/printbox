export type RangeResult =
  | { ok: true; ranges: [number, number][]; selected: number; normalized: string }
  | { ok: false; error: string };

/** Parse a page-range string against a document of `total` pages. Empty/null = all pages. */
export function parsePageRange(input: string | null | undefined, total: number): RangeResult {
  if (!Number.isInteger(total) || total < 1) return { ok: false, error: "Document has no pages" };
  const s = (input ?? "").replace(/\s+/g, "");
  if (s === "") return { ok: true, ranges: [[1, total]], selected: total, normalized: normalizeRanges([[1, total]]) };

  const parsed: [number, number][] = [];
  for (const part of s.split(",")) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!m) return { ok: false, error: `Invalid range "${part}"` };
    const a = Number(m[1]);
    const b = m[2] === undefined ? a : Number(m[2]);
    if (a < 1 || b < a) return { ok: false, error: `Invalid range "${part}"` };
    if (b > total) return { ok: false, error: `Page ${b} is beyond the last page (${total})` };
    parsed.push([a, b]);
  }
  const merged = mergeRanges(parsed);
  const selected = merged.reduce((n, [a, b]) => n + (b - a + 1), 0);
  return { ok: true, ranges: merged, selected, normalized: normalizeRanges(merged) };
}

function mergeRanges(ranges: [number, number][]): [number, number][] {
  const sorted = [...ranges].sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const out: [number, number][] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

function normalizeRanges(ranges: [number, number][]): string {
  return ranges.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(",");
}

export function countSelectedPages(input: string | null | undefined, total: number): number | null {
  const r = parsePageRange(input, total);
  return r.ok ? r.selected : null;
}
