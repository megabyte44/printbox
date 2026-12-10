import { describe, expect, it } from "vitest";
import { countSelectedPages, parsePageRange } from "./pageRange";

describe("parsePageRange (total=10)", () => {
  const sel = (s: string | null) => {
    const r = parsePageRange(s, 10);
    return r.ok ? r.selected : "err";
  };
  it.each([
    ["", 10], ["1-3,5", 4], ["1-3,2-4", 4], ["10", 1],
    ["0", "err"], ["3-2", "err"], ["11", "err"], ["1,,2", "err"], ["a", "err"],
    [" 1 - 3 , 5 ", 4], ["1-", "err"], ["-3", "err"], ["1-11", "err"],
  ])("%j -> %s", (input, expected) => expect(sel(input)).toBe(expected));

  it("null means all pages", () => expect(sel(null)).toBe(10));

  it("normalizes: sorted and merged", () => {
    const n = (s: string) => {
      const r = parsePageRange(s, 10);
      return r.ok ? r.normalized : null;
    };
    expect(n("")).toBe("1-10");
    expect(n("1-3,2-4")).toBe("1-4");
    expect(n("7,1-4")).toBe("1-4,7");
    expect(n("1-3,4-5")).toBe("1-5");
    expect(n("5-5")).toBe("5");
    expect(n("3,3,3")).toBe("3");
  });

  it("countSelectedPages", () => {
    expect(countSelectedPages("2-4", 10)).toBe(3);
    expect(countSelectedPages("x", 10)).toBeNull();
  });
});
