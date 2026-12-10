import { after } from "next/server";

/**
 * Run slow, non-critical work after the response is sent (serverless-safe). Outside a request scope
 * (scripts, tests) `after` throws, so the work is awaited inline instead. Never throws.
 */
export async function runAfter(work: () => Promise<unknown>): Promise<void> {
  const safe = async () => {
    try {
      await work();
    } catch (e) {
      console.error("deferred work failed:", e instanceof Error ? e.message : e);
    }
  };
  try {
    after(safe);
  } catch {
    await safe();
  }
}
