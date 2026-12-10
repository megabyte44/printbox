import { describe, expect, it } from "vitest";
import { formatToken, istDate, istDayOfYear, tokenLetter } from "./token";

describe("token", () => {
  it("uses Asia/Kolkata for the date", () => {
    // 2026-03-01T19:00Z is already 2026-03-02 00:30 in IST
    expect(istDate(new Date("2026-03-01T19:00:00Z"))).toBe("2026-03-02");
    expect(istDate(new Date("2026-03-01T18:29:00Z"))).toBe("2026-03-01");
  });
  it("day of year is 1-based", () => {
    expect(istDayOfYear(new Date("2026-01-01T00:00:00Z"))).toBe(1);
    expect(istDayOfYear(new Date("2026-12-31T00:00:00Z"))).toBe(365);
    expect(istDayOfYear(new Date("2026-12-31T19:00:00Z"))).toBe(1); // IST is already Jan 1 2027
  });
  it("letter = dayOfYear % 26", () => {
    expect(tokenLetter(new Date("2026-01-01T06:00:00Z"))).toBe("B"); // 1 % 26
    expect(tokenLetter(new Date("2026-01-26T06:00:00Z"))).toBe("A"); // 26 % 26
    expect(tokenLetter(new Date("2026-01-27T06:00:00Z"))).toBe("B");
  });
  it("formats", () => expect(formatToken(new Date("2026-01-01T06:00:00Z"), 17)).toBe("B-17"));
});
