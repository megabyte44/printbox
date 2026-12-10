"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Callout, Spinner, btnClass } from "@/components/ui/primitives";
import { api } from "@/lib/client/api";

/** Storage problem card: one message, one fix. `status` drives which action is primary. */
export function StorageCard({ status, message }: { status: string; message: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function recheck() {
    setBusy(true);
    setNote(null);
    try {
      const r = await api<{ storage: { status: string } }>("/api/dashboard/storage/check", { method: "POST" });
      if (r.storage.status === "ok") router.refresh();
      else setNote("Still not working. Please follow the steps above.");
    } catch (e) {
      setNote(e instanceof Error ? e.message : "Couldn't check right now");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <Callout tone="danger">{message}</Callout>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <a href="/api/auth/google/start?mode=reconnect" className={btnClass(status === "drive_full" ? "secondary" : "primary")} data-testid="reconnect">
          Reconnect Google Drive
        </a>
        <Button variant={status === "drive_full" ? "primary" : "ghost"} onClick={() => void recheck()} disabled={busy}>
          {busy && <Spinner />} Check again
        </Button>
      </div>
      {note && <p className="mt-3 text-[15px] text-ink-2" role="status">{note}</p>}
    </div>
  );
}
