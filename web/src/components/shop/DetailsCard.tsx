"use client";

import { cx } from "@/components/ui/primitives";

const CHIPS = ["Staple", "Spiral bind", "Urgent"];

export function DetailsCard({ name, note, locked, onName, onNote }: { name: string; note: string; locked: boolean; onName: (v: string) => void; onNote: (v: string) => void }) {
  const has = (c: string) => note.toLowerCase().includes(c.toLowerCase());
  const toggle = (c: string) => {
    if (has(c)) onNote(note.replace(new RegExp(`(,\\s*)?${c}(,\\s*)?`, "i"), (_m, a, b) => (a && b ? ", " : "")).trim());
    else onNote(note.trim() ? `${note.trim()}, ${c}` : c);
  };
  const field = "mt-1 block min-h-12 w-full rounded-input border border-line bg-surface-2 px-3 text-base placeholder:text-ink-3 focus:bg-surface";
  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="sname" className="text-sm font-medium text-ink-2">Your name</label>
        <input id="sname" className={field} maxLength={40} autoComplete="given-name" placeholder="So the shop can call you" value={name} disabled={locked} onChange={(e) => onName(e.target.value)} required />
        <p className="mt-1 text-[13px] text-ink-2">We&apos;ll remember it on this phone.</p>
      </div>
      <div>
        <label htmlFor="msg" className="text-sm font-medium text-ink-2">Note to the shop <span className="font-normal">(optional)</span></label>
        <textarea id="msg" className={`${field} min-h-[72px] py-2.5`} rows={2} maxLength={200} placeholder="Anything the shop should know" value={note} disabled={locked} onChange={(e) => onNote(e.target.value)} />
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Quick notes">
          {CHIPS.map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={has(c)}
              disabled={locked}
              onClick={() => toggle(c)}
              className={cx(
                "press min-h-11 rounded-full border px-4 text-[15px] font-medium disabled:opacity-60",
                has(c) ? "border-accent bg-accent-2 text-accent" : "border-line bg-surface text-ink-2 hover:border-accent",
              )}
            >
              {c}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
