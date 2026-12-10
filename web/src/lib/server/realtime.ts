import { after } from "next/server";
import { hmacHex32 } from "../crypto";
import { envVar } from "../envVar";
import type { RealtimeInfo } from "../realtimeTypes";

export type { RealtimeInfo };

export interface RealtimeConfig {
  url: string;
  anonKey: string;
  serviceKey: string;
}
/** Supabase Realtime "doorbell" config; null (feature off, clients just poll) unless all three vars are set. */
export function realtimeConfig(): RealtimeConfig | null {
  const url = envVar("SUPABASE_URL")?.trim().replace(/\/+$/, "");
  const anonKey = envVar("SUPABASE_ANON_KEY")?.trim();
  const serviceKey = envVar("SUPABASE_SERVICE_KEY")?.trim();
  return url && anonKey && serviceKey ? { url, anonKey, serviceKey } : null;
}

export const shopTopic = (shopId: string) => `pb-shop-${hmacHex32(`rt-shop:${shopId}`)}`;
export const jobTopic = (statusKey: string) => `pb-job-${hmacHex32(`rt-job:${statusKey}`)}`;

export const shopRealtime = (shopId: string): RealtimeInfo | null => infoFor(shopTopic(shopId));
export const jobRealtime = (statusKey: string): RealtimeInfo | null => infoFor(jobTopic(statusKey));

function infoFor(topic: string): RealtimeInfo | null {
  const c = realtimeConfig();
  return c ? { url: c.url, anonKey: c.anonKey, topic } : null;
}

async function send(c: RealtimeConfig, topics: string[]): Promise<void> {
  try {
    const res = await fetch(`${c.url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: c.serviceKey, authorization: `Bearer ${c.serviceKey}` },
      body: JSON.stringify({ messages: topics.map((topic) => ({ topic, event: "changed", payload: {}, private: false })) }),
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) console.warn(`realtime ring failed: HTTP ${res.status}`);
  } catch (e) {
    console.warn("realtime ring failed:", e instanceof Error ? e.message : e);
  }
}

/** Ring the doorbell on the given topic(s). Fire-and-forget: never throws, never delays the response. */
export function ring(...topics: string[]): void {
  const c = realtimeConfig();
  if (!c || topics.length === 0) return;
  const work = () => send(c, topics);
  try {
    after(work); // keeps running after the response on serverless
  } catch {
    void work(); // not inside a request scope (scripts, tests)
  }
}

export const ringShop = (shopId: string) => ring(shopTopic(shopId));
export const ringJob = (shopId: string, statusKey: string) => ring(shopTopic(shopId), jobTopic(statusKey));
