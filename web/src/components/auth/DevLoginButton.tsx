"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Callout, Spinner } from "@/components/ui/primitives";
import { api } from "@/lib/client/api";

/** Local-development only: skips Google and signs in as a test shop that uses local file storage. */
export function DevLoginButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ next: string }>("/api/auth/dev-login", { method: "POST" });
      router.push(r.next);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't sign in");
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <Button className="w-full" onClick={() => void go()} disabled={busy}>
        {busy && <Spinner />} Continue as a test shop (dev)
      </Button>
      <p className="text-center text-[13px] text-ink-2">Google isn&apos;t configured here, so this is the local test login.</p>
      {err && <Callout tone="danger">{err}</Callout>}
    </div>
  );
}
