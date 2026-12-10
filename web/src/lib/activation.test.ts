import { describe, expect, it } from "vitest";
import { CODE_ALPHABET, CODE_TTL_MS, codeExpiry, expiresInLabel, generateCode, hashCode, isRedeemable, normalizeCode } from "./activation";

describe("activation codes", () => {
  it("alphabet has no look-alike characters", () => {
    expect(CODE_ALPHABET).toBe("23456789ABCDEFGHJKMNPQRSTUVWXYZ");
    for (const bad of "01OIL") expect(CODE_ALPHABET).not.toContain(bad);
  });

  it("generates XXXX-XXXX from the alphabet, with variety", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const c = generateCode();
      expect(c).toMatch(new RegExp(`^[${CODE_ALPHABET}]{4}-[${CODE_ALPHABET}]{4}$`));
      seen.add(c);
    }
    expect(seen.size).toBeGreaterThan(190);
  });

  it("normalizes case, spaces and dashes", () => {
    expect(normalizeCode("7k3q-9m2d")).toBe("7K3Q9M2D");
    expect(normalizeCode("  7K3Q 9M2D ")).toBe("7K3Q9M2D");
    expect(normalizeCode("7K3Q9M2D")).toBe("7K3Q9M2D");
    expect(normalizeCode("7-K-3-Q-9-M-2-D")).toBe("7K3Q9M2D");
  });

  it("rejects wrong length or characters outside the alphabet", () => {
    expect(normalizeCode("")).toBeNull();
    expect(normalizeCode("7K3Q-9M2")).toBeNull();
    expect(normalizeCode("7K3Q-9M2DD")).toBeNull();
    expect(normalizeCode("0K3Q-9M2D")).toBeNull(); // 0 is not in the alphabet
    expect(normalizeCode("7K3Q-9M2!")).toBeNull();
  });

  it("hash is stable across spellings and is not the code itself", () => {
    const h = hashCode(normalizeCode("7k3q 9m2d")!);
    expect(h).toBe(hashCode(normalizeCode("7K3Q-9M2D")!));
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain("7K3Q");
  });

  it("expires 24 h after creation and is single use", () => {
    const t0 = new Date("2026-01-01T10:00:00Z");
    const exp = codeExpiry(t0);
    expect(exp.getTime() - t0.getTime()).toBe(CODE_TTL_MS);
    expect(isRedeemable({ expiresAt: exp, usedAt: null }, new Date(t0.getTime() + CODE_TTL_MS - 1))).toBe(true);
    expect(isRedeemable({ expiresAt: exp, usedAt: null }, exp)).toBe(false);
    expect(isRedeemable({ expiresAt: exp, usedAt: t0 }, t0)).toBe(false);
  });

  it("labels time left", () => {
    const t0 = new Date("2026-01-01T10:00:00Z");
    expect(expiresInLabel(codeExpiry(t0), t0)).toBe("24 h");
    expect(expiresInLabel(codeExpiry(t0), new Date(t0.getTime() + 60_000))).toBe("23 h");
    expect(expiresInLabel(new Date(t0.getTime() + 5 * 60_000), t0)).toBe("5 min");
    expect(expiresInLabel(t0, t0)).toBe("expired");
  });
});
