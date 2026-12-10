import { afterEach, expect, test } from "vitest";
import { envVar } from "./envVar";

afterEach(() => {
  delete process.env.PB_ZZ_TEST;
  delete process.env.ZZ_TEST;
});

test("PB_ prefixed value wins over the plain name", () => {
  process.env.ZZ_TEST = "plain";
  process.env.PB_ZZ_TEST = "prefixed";
  expect(envVar("ZZ_TEST")).toBe("prefixed");
});

test("falls back to the plain name when PB_ is unset or empty", () => {
  process.env.ZZ_TEST = "plain";
  expect(envVar("ZZ_TEST")).toBe("plain");
  process.env.PB_ZZ_TEST = "";
  expect(envVar("ZZ_TEST")).toBe("plain");
});

test("returns undefined when neither is set", () => {
  expect(envVar("ZZ_TEST")).toBeUndefined();
});
