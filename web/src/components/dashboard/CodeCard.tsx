"use client";

import { useState } from "react";
import { Button, Callout, Spinner } from "@/components/ui/primitives";
import { api } from "@/lib/client/api";
import { expiresInLabel } from "@/lib/activation";
import { CopyButton } from "./CopyButton";

export function CodeCard({ initial }: { initial: { code: string; expiresAt: string } | null }) {
  const [c, setC] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function renew() {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ code: string; expiresAt: string }>("/api/dashboard/code", { method: "POST" });
      setC({ code: r.code, expiresAt: r.expiresAt });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't make a new code");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {c ? (
        <>
          <p className="tnum select-all rounded-btn bg-accent-2 px-4 py-4 text-center font-mono text-[40px] font-bold leading-none tracking-[0.12em] text-accent sm:text-[44px]" data-testid="activation-code" aria-label={`Activation code ${c.code}`}>
            {c.code}
          </p>
          <p className="mt-3 text-center text-sm text-ink-2" suppressHydrationWarning>
            Works once · expires in {expiresInLabel(new Date(c.expiresAt), new Date())}
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <CopyButton text={c.code} label="Copy code" />
            <Button variant="ghost" onClick={() => void renew()} disabled={busy}>{busy && <Spinner />} Get a new code</Button>
          </div>
        </>
      ) : (
        <div className="text-center">
          <p className="text-ink-2">Your last code was used or has expired. Make a fresh one to connect a computer.</p>
          <Button className="mt-4 w-full" onClick={() => void renew()} disabled={busy}>{busy && <Spinner />} Get an activation code</Button>
        </div>
      )}
      {err && <div className="mt-3"><Callout tone="danger">{err}</Callout></div>}
    </div>
  );
}
