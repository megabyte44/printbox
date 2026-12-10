import { describe, expect, it } from "vitest";
import { computePrice, formatRupees, rateFor } from "./price";

const prices = { bwSingleP: 200, bwDoubleP: 150, colorSingleP: 1000, colorDoubleP: 800 };

describe("price", () => {
  it("picks the right rate", () => {
    expect(rateFor(prices, false, false)).toBe(200);
    expect(rateFor(prices, false, true)).toBe(150);
    expect(rateFor(prices, true, false)).toBe(1000);
    expect(rateFor(prices, true, true)).toBe(800);
  });
  it("matches the spec example: 2 copies x 24 pages, B&W double = 7200", () => {
    expect(computePrice(prices, { copies: 2, color: false, duplex: true, selectedPages: [24] })).toBe(7200);
  });
  it("sums across files", () => {
    expect(computePrice(prices, { copies: 3, color: true, duplex: false, selectedPages: [2, 3] })).toBe(15000);
  });
  it("formats rupees", () => {
    expect(formatRupees(7200)).toBe("₹72");
    expect(formatRupees(150)).toBe("₹1.50");
  });
});
