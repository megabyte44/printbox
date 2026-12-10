"use client";

import { useRef, useState } from "react";
import { Icon, cx } from "@/components/ui/primitives";
import { MAX_FILES } from "@/lib/env";

export function DropZone({ disabled, hasFiles, onFiles }: { disabled: boolean; hasFiles: boolean; onFiles: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        if (disabled) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!disabled) onFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <input
        ref={input}
        id="pdfs"
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="sr-only"
        disabled={disabled}
        onChange={(e) => {
          onFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      <label
        htmlFor="pdfs"
        className={cx(
          "press flex cursor-pointer flex-col items-center justify-center gap-1 rounded-card border-2 border-dashed text-center",
          hasFiles ? "min-h-16 flex-row gap-2 px-4 py-3" : "min-h-40 px-6 py-8",
          over ? "border-accent bg-accent-2" : "border-line bg-surface hover:border-accent",
          disabled && "pointer-events-none opacity-50",
        )}
      >
        <span className={cx("flex items-center justify-center rounded-full bg-accent-2 text-accent", hasFiles ? "h-8 w-8" : "mb-2 h-12 w-12")}>
          {hasFiles ? <Icon.plus size={18} /> : <Icon.upload size={24} />}
        </span>
        <span className="text-base font-semibold">{hasFiles ? "Add another PDF" : "Tap to add PDFs"}</span>
        {!hasFiles && (
          <span className="text-[15px] text-ink-2">
            <span className="hidden sm:inline">or drag and drop here. </span>Up to {MAX_FILES} files, 50 MB each
          </span>
        )}
      </label>
    </div>
  );
}
