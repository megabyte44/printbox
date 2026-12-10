"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Callout, Spinner } from "@/components/ui/primitives";
import { api } from "@/lib/client/api";
import type { Prices } from "@/lib/price";

const field = "mt-1.5 min-h-12 w-full rounded-input border border-line bg-surface-2 px-3 text-base text-ink placeholder:text-ink-3 focus:border-accent";
const label = "block text-[15px] font-semibold";

const toRupees = (p: number) => String(p / 100);
function toPaise(v: string): number | null {
  const n = Number(v.trim());
  if (!v.trim() || !Number.isFinite(n) || n < 0 || n > 1000) return null;
  return Math.round(n * 100);
}

const ROWS: { key: keyof Prices; title: string; hint: string }[] = [
  { key: "bwSingleP", title: "Black & white", hint: "One side" },
  { key: "bwDoubleP", title: "Black & white", hint: "Both sides" },
  { key: "colorSingleP", title: "Colour", hint: "One side" },
  { key: "colorDoubleP", title: "Colour", hint: "Both sides" },
];

/** Shop name + the four per-page prices (in rupees). Used by the setup page and the dashboard. */
export function ShopSettingsForm({ mode, initial }: { mode: "setup" | "dashboard"; initial: { name: string; prices: Prices } }) {
  const router = useRouter();
  const [name, setName] = useState(mode === "setup" ? "" : initial.name);
  const [prices, setPrices] = useState<Record<keyof Prices, string>>({
    bwSingleP: toRupees(initial.prices.bwSingleP),
    bwDoubleP: toRupees(initial.prices.bwDoubleP),
    colorSingleP: toRupees(initial.prices.colorSingleP),
    colorDoubleP: toRupees(initial.prices.colorDoubleP),
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setSaved(false);
    if (!name.trim()) return setErr("Give your shop a name. Students see it on the order page.");
    const p = {} as Prices;
    for (const r of ROWS) {
      const v = toPaise(prices[r.key]);
      if (v === null) return setErr("Prices must be numbers between 0 and 1000.");
      p[r.key] = v;
    }
    setBusy(true);
    try {
      if (mode === "setup") {
        await api("/api/dashboard/setup", { method: "POST", json: { name: name.trim(), prices: p } });
        router.push("/dashboard");
        router.refresh();
      } else {
        await api("/api/dashboard/shop", { method: "PATCH", json: { name: name.trim(), prices: p } });
        setSaved(true);
        router.refresh();
        setBusy(false);
      }
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Couldn't save. Please try again.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="space-y-6">
      <div>
        <label htmlFor="shop-name" className={label}>Shop name</label>
        <input id="shop-name" className={field} value={name} maxLength={60} placeholder="e.g. Ravi Xerox & Stationery" autoComplete="organization" onChange={(e) => { setName(e.target.value); setSaved(false); }} />
      </div>

      <fieldset>
        <legend className={label}>Price per printed page (₹)</legend>
        <div className="mt-1.5 grid grid-cols-2 gap-3">
          {ROWS.map((r) => (
            <div key={r.key} className="rounded-btn border border-line bg-surface-2 p-3">
              <label htmlFor={`price-${r.key}`} className="block text-[13px] font-semibold leading-tight text-ink-2">
                {r.title}<span className="block font-medium text-ink-3">{r.hint}</span>
              </label>
              <div className="mt-2 flex items-center gap-1.5 rounded-input border border-line bg-surface px-3 focus-within:border-accent">
                <span aria-hidden className="text-ink-2">₹</span>
                <input
                  id={`price-${r.key}`}
                  inputMode="decimal"
                  className="tnum min-h-11 w-full min-w-0 bg-transparent text-base font-semibold text-ink outline-none"
                  value={prices[r.key]}
                  onChange={(e) => { setPrices((c) => ({ ...c, [r.key]: e.target.value })); setSaved(false); }}
                />
              </div>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[13px] text-ink-2">You can change these any time from your dashboard.</p>
      </fieldset>

      {err && <Callout tone="danger">{err}</Callout>}
      {saved && <Callout tone="success" role="status">Saved.</Callout>}
      <Button type="submit" className="w-full sm:w-auto" disabled={busy}>
        {busy && <Spinner />} {mode === "setup" ? "Save and continue" : "Save changes"} {mode === "setup" && !busy && <span aria-hidden>→</span>}
      </Button>
    </form>
  );
}
