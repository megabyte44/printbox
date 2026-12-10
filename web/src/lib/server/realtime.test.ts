import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { jobTopic, realtimeConfig, ring, shopRealtime, shopTopic } from "./realtime";

const VARS = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_KEY"];
const saved: Record<string, string | undefined> = {};
beforeEach(() => VARS.forEach((v) => { saved[v] = process.env[v]; delete process.env[v]; delete process.env["PB_" + v]; }));
afterEach(() => { VARS.forEach((v) => { if (saved[v] === undefined) delete process.env[v]; else process.env[v] = saved[v]; }); vi.unstubAllGlobals(); });

function configure() {
  process.env.SUPABASE_URL = "https://abc.supabase.co/";
  process.env.SUPABASE_ANON_KEY = "anon";
  process.env.SUPABASE_SERVICE_KEY = "service";
}

describe("realtime topics", () => {
  it("are deterministic, prefixed, and differ per shop/job and kind", () => {
    expect(shopTopic("a")).toBe(shopTopic("a"));
    expect(shopTopic("a")).toMatch(/^pb-shop-[0-9a-f]{32}$/);
    expect(jobTopic("a")).toMatch(/^pb-job-[0-9a-f]{32}$/);
    expect(shopTopic("a")).not.toBe(shopTopic("b"));
    expect(jobTopic("a")).not.toBe(jobTopic("b"));
    expect(shopTopic("a").slice(8)).not.toBe(jobTopic("a").slice(7));
  });
});

describe("realtimeConfig", () => {
  it("is null unless all three vars are set", () => {
    expect(realtimeConfig()).toBeNull();
    process.env.SUPABASE_URL = "https://abc.supabase.co";
    process.env.SUPABASE_ANON_KEY = "anon";
    expect(realtimeConfig()).toBeNull();
    expect(shopRealtime("x")).toBeNull();
    process.env.SUPABASE_SERVICE_KEY = "service";
    expect(realtimeConfig()).toEqual({ url: "https://abc.supabase.co", anonKey: "anon", serviceKey: "service" });
    expect(shopRealtime("x")).toEqual({ url: "https://abc.supabase.co", anonKey: "anon", topic: shopTopic("x") });
  });
});

describe("ring", () => {
  it("is a no-op without config", () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    ring("pb-shop-x");
    expect(f).not.toHaveBeenCalled();
  });
  it("posts the exact broadcast request", async () => {
    configure();
    const f = vi.fn().mockResolvedValue({ ok: true, status: 202 });
    vi.stubGlobal("fetch", f);
    ring("pb-shop-x");
    await vi.waitFor(() => expect(f).toHaveBeenCalledTimes(1));
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("https://abc.supabase.co/realtime/v1/api/broadcast");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ apikey: "service", authorization: "Bearer service" });
    expect(JSON.parse(init.body)).toEqual({ messages: [{ topic: "pb-shop-x", event: "changed", payload: {}, private: false }] });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
  it("swallows network errors", async () => {
    configure();
    const f = vi.fn().mockRejectedValue(new Error("boom"));
    vi.stubGlobal("fetch", f);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() => ring("t")).not.toThrow();
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    warn.mockRestore();
  });
});
