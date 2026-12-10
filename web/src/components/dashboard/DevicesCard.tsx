"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Callout } from "@/components/ui/primitives";
import { api } from "@/lib/client/api";

export interface DeviceRow {
  id: string;
  name: string;
  lastSeen: string; // human label computed on the server
  online: boolean;
}

export function DevicesCard({ devices }: { devices: DeviceRow[] }) {
  const router = useRouter();
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function revoke(id: string) {
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/dashboard/devices/${id}/revoke`, { method: "POST" });
      setConfirm(null);
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't disconnect");
    } finally {
      setBusy(false);
    }
  }

  if (devices.length === 0) {
    return <p className="rounded-btn bg-surface-2 px-4 py-5 text-center text-[15px] text-ink-2">No computers yet. Install Printbox and enter your activation code to connect one.</p>;
  }
  return (
    <div>
      <ul className="divide-y divide-line" aria-label="Connected computers">
        {devices.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{d.name}</p>
              <p className="flex items-center gap-1.5 text-sm text-ink-2">
                <span aria-hidden className={`h-2 w-2 rounded-full ${d.online ? "bg-success-solid" : "bg-ink-3"}`} />
                {d.lastSeen}
              </p>
            </div>
            {confirm === d.id ? (
              <div className="flex items-center gap-2">
                <Button variant="danger" className="!min-h-10 px-3 text-[15px]" disabled={busy} onClick={() => void revoke(d.id)}>Disconnect</Button>
                <Button variant="ghost" className="!min-h-10 px-3 text-[15px]" onClick={() => setConfirm(null)}>Cancel</Button>
              </div>
            ) : (
              <Button variant="secondary" className="!min-h-10 px-3 text-[15px]" onClick={() => setConfirm(d.id)} aria-label={`Disconnect ${d.name}`}>Disconnect</Button>
            )}
          </li>
        ))}
      </ul>
      {confirm && <p className="mt-3 text-[13px] text-ink-2">That computer will be signed out and stop taking orders. You can connect it again with a new code.</p>}
      {err && <div className="mt-3"><Callout tone="danger">{err}</Callout></div>}
    </div>
  );
}
