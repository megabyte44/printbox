import { Pill } from "@/components/ui/primitives";
import type { ShopInfo } from "./types";

export function ClosedState({ status, message }: { status: ShopInfo["status"]; message?: string }) {
  const paused = status === "paused";
  return (
    <section role="alert" className="rounded-card border border-line bg-surface px-6 py-10 text-center shadow-card">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-surface-2 text-ink-2">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          {paused ? <path d="M9 5v14M15 5v14" /> : <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>}
        </svg>
      </div>
      <h2 className="mt-4 text-[22px] font-bold tracking-tight">{paused ? "Paused for a moment" : "Shop is closed right now"}</h2>
      <p className="mx-auto mt-2 max-w-xs text-ink-2">
        {message ??
          (paused
            ? "The shop has paused new orders. This page updates by itself, so just keep it open."
            : "It opens when the owner turns on Printbox. This page updates by itself.")}
      </p>
      <div className="mt-4 flex justify-center"><Pill tone="neutral">Checking again every few seconds</Pill></div>
    </section>
  );
}
