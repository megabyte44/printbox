"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Callout } from "@/components/ui/primitives";
import { Shell } from "@/components/ui/Shell";
import { StateCard } from "@/components/ui/StateCard";
import { api } from "@/lib/client/api";
import { fileSize } from "@/lib/client/format";
import { getSavedName, rememberOrder, saveName } from "@/lib/client/local";
import { hasPdfMagic, inspectPdf } from "@/lib/client/pdf";
import { MAX_FILES, MAX_FILE_BYTES } from "@/lib/env";
import { parsePageRange } from "@/lib/pageRange";
import { computePrice, formatRupees } from "@/lib/price";
import { ClosedState } from "./ClosedState";
import { DetailsCard } from "./DetailsCard";
import { DropZone } from "./DropZone";
import { FileCard } from "./FileCard";
import { Segmented, Stepper } from "./Options";
import { ShopHeader, ShopHeaderSkeleton } from "./ShopHeader";
import { StickyBar } from "./StickyBar";
import { SuccessScreen } from "./SuccessScreen";
import type { Item, ShopInfo } from "./types";
import { useSendOrder } from "./useSendOrder";

const sectionTitle = "mb-3 text-[13px] font-semibold uppercase tracking-wider text-ink-2";
const card = "rounded-card border border-line bg-surface p-4 shadow-card sm:p-5";

export default function UploadForm({ slug }: { slug: string }) {
  const [shop, setShop] = useState<ShopInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [copies, setCopies] = useState(1);
  const [color, setColor] = useState(false);
  const [duplex, setDuplex] = useState(false);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);

  const loadShop = useCallback(async () => {
    try {
      setShop(await api<ShopInfo>(`/api/shops/${encodeURIComponent(slug)}`));
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Could not load the shop");
    }
  }, [slug]);

  useEffect(() => {
    const first = setTimeout(() => void loadShop(), 0);
    const t = setInterval(() => void loadShop(), 15000);
    const n = setTimeout(() => setName(getSavedName()), 0);
    return () => {
      clearTimeout(first);
      clearInterval(t);
      clearTimeout(n);
    };
  }, [loadShop]);

  const patch = useCallback((id: string, p: Partial<Item>) => setItems((cur) => cur.map((i) => (i.id === id ? { ...i, ...p } : i))), []);
  const order = useSendOrder(
    slug,
    items,
    patch,
    () => setItems((cur) => cur.map((i) => ({ ...i, progress: 0, done: false }))),
    () => void loadShop(),
  );

  const { sent } = order;
  const shopName = shop?.name;
  useEffect(() => {
    if (sent && shopName) rememberOrder({ statusKey: sent.statusKey, token: sent.token, shopName });
  }, [sent, shopName]);

  async function addFiles(picked: File[]) {
    setFileError(null);
    const room = MAX_FILES - items.length;
    if (picked.length > room) setFileError(`You can add up to ${MAX_FILES} files per order.`);
    for (const file of picked.slice(0, Math.max(room, 0))) {
      const id = crypto.randomUUID();
      const base: Item = { id, file, pages: null, thumb: null, pageRange: "", progress: 0, done: false };
      if (file.size > MAX_FILE_BYTES) {
        setItems((c) => [...c, { ...base, error: `Too large (${fileSize(file.size)}). Max 50 MB per file.` }]);
        continue;
      }
      if (file.size === 0 || !(await hasPdfMagic(file))) {
        setItems((c) => [...c, { ...base, error: "This isn't a PDF file." }]);
        continue;
      }
      setItems((c) => [...c, base]);
      inspectPdf(file).then(
        (info) => patch(id, info),
        () => patch(id, { error: "Couldn't read this PDF (damaged or password-protected)." }),
      );
    }
  }

  const rows = useMemo(
    () => items.map((i) => ({ item: i, range: i.pages && !i.error ? parsePageRange(i.pageRange, i.pages) : null })),
    [items],
  );
  const selectedPages = rows.map((r) => (r.range && r.range.ok ? r.range.selected : 0));
  const totalPages = selectedPages.reduce((a, b) => a + b, 0);
  const priceP = shop ? computePrice(shop.prices, { copies, color, duplex, selectedPages }) : 0;

  if (loadError && !shop) {
    return (
      <Shell>
        <StateCard title="Shop not found" action={{ href: "/", label: "Go to Printbox" }}>
          <p>{loadError}. Check the QR code or link and try again.</p>
        </StateCard>
      </Shell>
    );
  }
  if (!shop) {
    return (
      <Shell>
        <ShopHeaderSkeleton />
      </Shell>
    );
  }

  const open = shop.status === "open";
  const locked = order.sending;
  const blocker = !open
    ? "Shop isn't taking orders"
    : items.length === 0
      ? "Add a PDF to continue"
      : items.some((i) => i.error)
        ? "Remove the file with a problem"
        : items.some((i) => i.pages === null)
          ? "Reading your PDF…"
          : rows.some((r) => r.range && !r.range.ok)
            ? "Fix the page numbers above"
            : !name.trim()
              ? "Enter your name to continue"
              : null;
  const rate = (c: boolean, d: boolean) => formatRupees(c ? (d ? shop.prices.colorDoubleP : shop.prices.colorSingleP) : d ? shop.prices.bwDoubleP : shop.prices.bwSingleP);
  const perPage = (c: boolean, d: boolean) => `${rate(c, d)}/page`;

  return (
    <Shell>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (blocker || locked) return;
          saveName(name.trim());
          void order.send({ name, note, copies, color, duplex });
        }}
        noValidate
        className="space-y-6 pb-44"
      >
        <ShopHeader shop={shop} />

        {!open ? (
          <ClosedState status={shop.status} message={shop.message} />
        ) : (
          <>
            <section aria-labelledby="files-h">
              <h2 id="files-h" className={sectionTitle}>Your files</h2>
              <div className="space-y-3">
                {items.length > 0 && (
                  <ul className="space-y-3">
                    {rows.map(({ item }) => (
                      <FileCard key={item.id} item={item} locked={locked} onChange={(p) => patch(item.id, p)} onRemove={() => setItems((c) => c.filter((x) => x.id !== item.id))} />
                    ))}
                  </ul>
                )}
                {!locked && <DropZone disabled={items.length >= MAX_FILES} hasFiles={items.length > 0} onFiles={(f) => void addFiles(f)} />}
                {fileError && <Callout tone="warning">{fileError}</Callout>}
              </div>
            </section>

            <section aria-labelledby="opts-h">
              <h2 id="opts-h" className={sectionTitle}>Print options</h2>
              <div className={`${card} space-y-5`}>
                <Stepper value={copies} min={1} max={50} disabled={locked} onChange={setCopies} />
                <Segmented
                  legend="Colour"
                  value={color ? "c" : "b"}
                  disabled={locked}
                  onChange={(v) => setColor(v === "c")}
                  options={[
                    { value: "b", label: "Black & white", price: perPage(false, duplex) },
                    { value: "c", label: "Colour", price: perPage(true, duplex) },
                  ]}
                />
                <Segmented
                  legend="Sides"
                  value={duplex ? "d" : "s"}
                  disabled={locked}
                  onChange={(v) => setDuplex(v === "d")}
                  options={[
                    { value: "s", label: "One side", price: perPage(color, false) },
                    { value: "d", label: "Both sides", price: perPage(color, true) },
                  ]}
                />
              </div>
            </section>

            <section aria-labelledby="you-h">
              <h2 id="you-h" className={sectionTitle}>About you</h2>
              <div className={card}>
                <DetailsCard name={name} note={note} locked={locked} onName={setName} onNote={setNote} />
              </div>
            </section>

            {order.error && <Callout tone="danger">{order.error}{order.canRetry ? " Your files already sent are safe. Tap Retry sending." : ""}</Callout>}
          </>
        )}

        {open && (
          <StickyBar
            pages={totalPages}
            copies={copies}
            priceP={priceP}
            blocker={blocker}
            retry={order.canRetry}
            sending={
              order.sending
                ? {
                    message: order.offline ? "Connection lost. Resuming…" : (order.message ?? ""),
                    percent: overallPercent(items),
                    offline: order.offline,
                  }
                : null
            }
          />
        )}
      </form>

      {order.sent && <SuccessScreen sent={order.sent} shopName={shop.name} priceP={priceP} />}
    </Shell>
  );
}

function overallPercent(items: Item[]): number {
  const total = items.reduce((n, i) => n + i.file.size, 0);
  if (total === 0) return 0;
  const sent = items.reduce((n, i) => n + (i.done ? i.file.size : Math.min(i.progress, i.file.size)), 0);
  return Math.min(100, Math.round((sent / total) * 100));
}
