"use client";

import { useState } from "react";
import { Button, Icon } from "@/components/ui/primitives";

export function CopyButton({ text, label = "Copy", className }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      window.prompt("Copy this", text);
    }
    setDone(true);
    setTimeout(() => setDone(false), 2000);
  }
  return (
    <Button variant="secondary" className={className} onClick={() => void copy()}>
      {done ? <><Icon.check size={16} /> Copied</> : label}
    </Button>
  );
}
