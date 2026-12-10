"use client";

import { useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { uploadResumable } from "@/lib/client/uploader";
import type { Item } from "./types";

interface Created {
  jobId: string;
  statusKey: string;
  uploadMode?: "auto" | "direct" | "relay";
  files: { fileId: string; uploadUrl: string; relayUrl?: string }[];
  storageIds: (string | null)[];
  completed: Set<number>;
}

export interface OrderInput {
  name: string;
  note: string;
  copies: number;
  color: boolean;
  duplex: boolean;
}

export interface Sent {
  token: string;
  statusKey: string;
  statusUrl: string;
}

/** Creates the order, uploads each file (resumable), submits. Calling `send` again after a failure resumes. */
export function useSendOrder(slug: string, items: Item[], patch: (id: string, p: Partial<Item>) => void, resetProgress: () => void, onExpired: () => void) {
  const created = useRef<Created | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);

  async function send(input: OrderInput) {
    if (message) return;
    setError(null);
    try {
      if (!created.current) {
        setMessage("Creating your order…");
        const res = await api<Omit<Created, "storageIds" | "completed">>(`/api/shops/${encodeURIComponent(slug)}/jobs`, {
          method: "POST",
          json: {
            studentName: input.name.trim(),
            message: input.note.trim() || null,
            copies: input.copies,
            color: input.color,
            duplex: input.duplex,
            files: items.map((i) => ({ name: i.file.name, size: i.file.size, pages: i.pages, pageRange: i.pageRange.trim() })),
          },
        });
        created.current = { ...res, storageIds: items.map(() => null), completed: new Set() };
        setCanRetry(true);
      }
      const c = created.current;
      for (let i = 0; i < items.length; i++) {
        if (c.completed.has(i)) continue;
        setMessage(items.length > 1 ? `Sending file ${i + 1} of ${items.length}…` : "Sending your file…");
        const storageId =
          c.storageIds[i] ??
          (await uploadResumable(c.files[i].uploadUrl, items[i].file, {
            relayUrl: c.files[i].relayUrl,
            mode: c.uploadMode,
            resume: items[i].progress > 0,
            onProgress: (loaded) => patch(items[i].id, { progress: loaded }),
            onConnection: setOffline,
          }));
        setOffline(false);
        c.storageIds[i] = storageId;
        await api(`/api/jobs/${c.jobId}/files/${c.files[i].fileId}/complete`, { method: "POST", json: { statusKey: c.statusKey, storageFileId: storageId } });
        patch(items[i].id, { done: true, progress: items[i].file.size });
        c.completed.add(i);
      }
      setMessage("Getting your token…");
      const sub = await api<{ token: string; statusUrl: string }>(`/api/jobs/${c.jobId}/submit`, { method: "POST", json: { statusKey: c.statusKey } });
      setSent({ token: sub.token, statusKey: c.statusKey, statusUrl: sub.statusUrl });
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === "expired" || code === "blocked" || code === "shop_closed" || code === "shop_paused") {
        created.current = null; // start over with a fresh order
        setCanRetry(false);
        resetProgress();
        onExpired();
      }
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setMessage(null);
      setOffline(false);
    }
  }

  return { send, sending: message !== null, message, offline, error, canRetry, sent };
}
