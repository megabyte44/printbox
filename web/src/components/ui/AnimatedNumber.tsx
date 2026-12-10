"use client";

import { useEffect, useRef, useState } from "react";
import { formatRupees } from "@/lib/price";

/** Rupee amount (in paise) that counts to its new value in ~300 ms. Reduced motion: jumps. */
export function AnimatedRupees({ paise, className, testId }: { paise: number; className?: string; testId?: string }) {
  const [shown, setShown] = useState(paise);
  const from = useRef(paise);
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    const a = from.current;
    if (reduce || a === paise) {
      from.current = paise;
      const t = setTimeout(() => setShown(paise), 0);
      return () => clearTimeout(t);
    }
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / 300);
      const eased = 1 - Math.pow(1 - k, 3);
      const v = Math.round(a + (paise - a) * eased);
      from.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [paise]);
  return (
    <span className={className} data-testid={testId}>
      <span aria-hidden className="tnum">{formatRupees(shown)}</span>
      <span className="sr-only">{formatRupees(paise)}</span>
    </span>
  );
}
