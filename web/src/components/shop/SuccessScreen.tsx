"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LogoMark } from "@/components/Logo";
import { Button, Icon } from "@/components/ui/primitives";
import { burstConfetti } from "@/lib/client/confetti";
import { formatRupees } from "@/lib/price";
import type { Sent } from "./useSendOrder";

export function SuccessScreen({ sent, shopName, priceP }: { sent: Sent; shopName: string; priceP: number }) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);

  useEffect(() => {
    burstConfetti();
    try {
      navigator.vibrate?.(60);
    } catch {
      /* not supported */
    }
    const t = setTimeout(() => setCanShare(typeof navigator.share === "function"), 0);
    return () => clearTimeout(t);
  }, []);

  const url = () => `${window.location.origin}${sent.statusUrl}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(url());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy this link", url());
    }
  }
  async function share() {
    try {
      await navigator.share({ title: `Printbox ${sent.token}`, text: `My print order ${sent.token} at ${shopName}`, url: url() });
    } catch {
      /* cancelled */
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="done-h" className="pb-enter fixed inset-0 z-30 overflow-y-auto bg-bg">
      <div className="mx-auto flex min-h-full max-w-md flex-col items-center justify-center px-6 py-10 text-center">
        <div className="pb-pop flex h-20 w-20 items-center justify-center rounded-full bg-success-solid text-on-success shadow-raised">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path className="pb-draw" d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        </div>
        <h1 id="done-h" className="mt-6 text-[28px] font-bold tracking-tight">Sent to {shopName}</h1>
        <p className="mt-1 text-ink-2">Show this at the counter</p>
        <p className="tnum pb-pop mt-6 rounded-card border border-line bg-surface px-8 py-4 text-[64px] font-bold leading-none tracking-tight text-accent shadow-card" aria-label={`Your token is ${sent.token}`} data-testid="token">
          {sent.token}
        </p>
        <p className="tnum mt-4 text-[15px] text-ink-2">
          {`Total ${formatRupees(priceP)}. Pay at the counter when you collect.`}
        </p>

        <div className="mt-8 flex w-full flex-col gap-3">
          <Button className="w-full" onClick={() => router.push(sent.statusUrl)}>Track status <span aria-hidden>→</span></Button>
          <div className={canShare ? "grid grid-cols-2 gap-3" : "grid gap-3"}>
            <Button variant="secondary" onClick={() => void copy()}>{copied ? <><Icon.check size={16} /> Copied</> : "Copy link"}</Button>
            {canShare ? <Button variant="secondary" onClick={() => void share()}>Share</Button> : null}
          </div>
        </div>
        {copied && <div className="sr-only" role="status">Link copied</div>}
        <div className="mt-10 flex items-center gap-2 text-sm text-ink-2"><LogoMark size={20} /> Printbox</div>
      </div>
    </div>
  );
}
