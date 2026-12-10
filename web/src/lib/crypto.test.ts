import { beforeAll, describe, expect, it } from "vitest";
import { apiKeyMatches, decrypt, encrypt, newApiKey, newSlug, sha256Hex, signState, verifyState } from "./crypto";

beforeAll(() => {
  process.env.TOKEN_ENC_KEY = Buffer.alloc(32, 7).toString("base64");
});

describe("crypto", () => {
  it("round-trips AES-256-GCM and uses a fresh IV", () => {
    const a = encrypt("refresh-token");
    expect(decrypt(a)).toBe("refresh-token");
    expect(encrypt("refresh-token")).not.toBe(a);
  });
  it("detects tampering", () => {
    const [iv, tag, ct] = encrypt("secret").split(".");
    const flipped = (ct[0] === "A" ? "B" : "A") + ct.slice(1);
    expect(() => decrypt(`${iv}.${tag}.${flipped}`)).toThrow();
  });
  it("signs and verifies state, bound to shop and expiry", () => {
    const now = 1_000_000;
    const s = signState("shop-1", now);
    expect(verifyState(s, now + 1000)).toBe("shop-1");
    expect(verifyState(s, now + 11 * 60 * 1000)).toBeNull();
    const [body, sig] = s.split(".");
    const forged = Buffer.from(JSON.stringify({ shopId: "other", exp: now + 99999999 })).toString("base64url");
    expect(verifyState(`${forged}.${sig}`, now)).toBeNull();
    expect(verifyState(`${body}.x`, now)).toBeNull();
    expect(verifyState("garbage", now)).toBeNull();
  });
  it("api keys", () => {
    const k = newApiKey();
    expect(k).toMatch(/^pq_[0-9a-f]{40}$/);
    expect(apiKeyMatches(k, sha256Hex(k))).toBe(true);
    expect(apiKeyMatches(newApiKey(), sha256Hex(k))).toBe(false);
    expect(newSlug()).toMatch(/^[a-z0-9]{8}$/);
  });
});
