import { describe, expect, it } from "vitest";
import { createJobSchema, patchShopSchema } from "./validation";

const file = { name: "a.pdf", size: 10, pages: 3, pageRange: "" };
const job = { studentName: "Priya", copies: 1, color: false, duplex: false, files: [file] };

describe("validation", () => {
  it("accepts a valid job and trims the name", () => {
    const r = createJobSchema.safeParse({ ...job, studentName: "  Priya " });
    expect(r.success && r.data.studentName).toBe("Priya");
  });
  it.each([
    ["empty name", { studentName: "  " }],
    ["name too long", { studentName: "x".repeat(41) }],
    ["message too long", { message: "x".repeat(201) }],
    ["copies 0", { copies: 0 }],
    ["copies 51", { copies: 51 }],
    ["no files", { files: [] }],
    ["11 files", { files: Array(11).fill(file) }],
  ])("rejects %s", (_n, patch) => expect(createJobSchema.safeParse({ ...job, ...patch }).success).toBe(false));

  it("patch validates prices and rejects the removed payment fields", () => {
    expect(patchShopSchema.safeParse({ name: "Ravi", status: "open", prices: { bwSingleP: 100 } }).success).toBe(true);
    expect(patchShopSchema.safeParse({ upiId: "ravi@upi" }).success).toBe(false);
    expect(patchShopSchema.safeParse({ prepayRequired: false }).success).toBe(false);
    expect(patchShopSchema.safeParse({ prices: { bwSingleP: 100001 } }).success).toBe(false);
    expect(patchShopSchema.safeParse({ prices: { bwSingleP: -1 } }).success).toBe(false);
    expect(patchShopSchema.safeParse({ status: "nope" }).success).toBe(false);
    expect(patchShopSchema.safeParse({ bogus: 1 }).success).toBe(false);
  });
});
