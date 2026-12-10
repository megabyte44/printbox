"use client";

import { useEffect, useRef, useState } from "react";
import { MyOrders } from "@/components/status/MyOrders";
import { Timeline } from "@/components/status/Timeline";
import { Callout, Icon, Pill, Skeleton, Button, cx } from "@/components/ui/primitives";
import { Shell } from "@/components/ui/Shell";
import { StateCard } from "@/components/ui/StateCard";
import { api } from "@/lib/client/api";
import { burstConfetti } from "@/lib/client/confetti";
import { plural } from "@/lib/client/format";
import { rememberOrder } from "@/lib/client/local";
import { formatRupees } from "@/lib/price";
import type { RealtimeInfo } from "@/lib/realtimeTypes";

interface Status {
  token: string | null;
  shopName: string;
  status: string;
  shopOnline?: boolean;
  priceP: number;
  positionInQueue?: number;
  files: { name: string; selectedPages: number }[];
  copies: number;
  color: boolean;
  duplex: boolean;
  realtime?: RealtimeInfo | null;
}

export default function StatusView({ statusKey }: { statusKey: string }) {
  const [s, setS] = useState<Status | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [notif, setNotif] = useState<NotificationPermission | "unsupported">("unsupported");
  const prev = useRef<string | null>(null);

  const finished = s?.status === "done" || s?.status === "expired" || s?.status === "blocked";

  // Live updates: a Supabase Realtime "doorbell" tells us when to refetch; polling is the slow safety net
  // (30 s while subscribed, 5 s otherwise, which is also the behaviour when realtime is off or the socket fails).
  useEffect(() => {
    if (finished) return;
    let stop = false;
    let subscribed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let client: { removeAllChannels: () => unknown; disconnect: () => unknown } | null = null;
    let connectedTopic: string | null = null;

    async function tick() {
      try {
        const next = await api<Status>(`/api/status/${statusKey}`);
        if (stop) return;
        setS(next);
        setErr(null);
        if (next.realtime && next.realtime.topic !== connectedTopic) {
          connectedTopic = next.realtime.topic;
          void connect(next.realtime);
        }
      } catch (e) {
        if (stop) return;
        if ((e as { code?: string }).code === "not_found") setNotFound(true);
        else setErr("Can't reach the server. Retrying…");
      }
    }
    function schedule() {
      clearTimeout(timer);
      if (stop) return;
      timer = setTimeout(() => void tick().finally(schedule), subscribed ? 30_000 : 5000);
    }
    function ringNow() {
      void tick().finally(schedule);
    }
    async function connect(rt: RealtimeInfo) {
      try {
        const { RealtimeClient } = await import("@supabase/realtime-js");
        if (stop) return;
        const rc = new RealtimeClient(`${rt.url.replace(/^http/, "ws")}/realtime/v1`, { params: { apikey: rt.anonKey } });
        client = rc;
        rc.channel(rt.topic, { config: { broadcast: { self: false }, private: false } })
          .on("broadcast", { event: "changed" }, ringNow)
          .subscribe((st: string) => {
            if (stop) return;
            const now = st === "SUBSCRIBED";
            if (now === subscribed) return;
            subscribed = now;
            if (now) ringNow(); // catch anything missed before the socket joined
            else schedule();
          });
      } catch {
        /* realtime is optional: polling carries on */
      }
    }
    function onVisible() {
      if (document.visibilityState === "visible") ringNow();
    }

    void tick().finally(schedule);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      try {
        void client?.removeAllChannels();
        void client?.disconnect();
      } catch {
        /* already closed */
      }
    };
  }, [statusKey, finished]);

  useEffect(() => {
    const n = setTimeout(() => setNotif(typeof Notification === "undefined" ? "unsupported" : Notification.permission), 0);
    return () => clearTimeout(n);
  }, []);

  const status = s?.status;
  const token = s?.token;
  const shopName = s?.shopName;
  const position = s?.positionInQueue;

  // Remember this order on the phone.
  useEffect(() => {
    if (token && shopName) rememberOrder({ statusKey, token, shopName });
  }, [statusKey, token, shopName]);

  // Tab title.
  useEffect(() => {
    if (!status) return;
    const t = token ?? "Order";
    document.title =
      status === "ready" ? `✅ Ready — ${t}`
        : status === "printing" ? `Printing — ${t}`
          : status === "uploaded" ? `${t}${position ? ` · #${position} in line` : ""} · Printbox`
            : `${t} · Printbox`;
  }, [status, token, position]);

  // Celebrate when it turns Ready (not on first load, which is just shown calmly).
  useEffect(() => {
    if (!status) return;
    if (status === "ready" && prev.current !== null && prev.current !== "ready") {
      burstConfetti();
      try {
        navigator.vibrate?.([200, 100, 200]);
      } catch {
        /* unsupported */
      }
      try {
        if (typeof Notification !== "undefined" && Notification.permission === "granted") {
          new Notification(`Ready to collect — ${token}`, { body: `Your prints are ready at ${shopName}.`, icon: "/icon-192.png" });
        }
      } catch {
        /* some mobile browsers only allow notifications via service worker */
      }
    }
    prev.current = status;
  }, [status, token, shopName]);

  async function enableNotify() {
    try {
      setNotif(await Notification.requestPermission());
    } catch {
      setNotif("denied");
    }
  }

  if (notFound) {
    return (
      <Shell>
        <StateCard title="We can't find this order" action={{ href: "/", label: "Go to Printbox" }}>
          <p>The link may be mistyped, or the order was cleared after it was collected.</p>
        </StateCard>
        <div className="mt-6"><MyOrders currentKey={statusKey} /></div>
      </Shell>
    );
  }
  if (!s) {
    return (
      <Shell>
        <div className="space-y-4" role="status" aria-label="Loading your order">
          <Skeleton className="h-44 w-full rounded-card" />
          <Skeleton className="h-52 w-full rounded-card" />
          <Skeleton className="h-28 w-full rounded-card" />
        </div>
      </Shell>
    );
  }

  if (s.status === "expired" || s.status === "blocked") {
    return (
      <Shell>
        <StateCard tone="danger" title={s.status === "expired" ? "This order expired" : "This order was cancelled"} action={{ href: "/", label: "Go to Printbox" }}>
          <p>{s.status === "expired" ? "Orders that aren't printed within 24 hours are cleared and the files are deleted. Scan the shop's QR code to send again." : "The shop cancelled this order and the files were deleted. Please ask at the counter."}</p>
        </StateCard>
      </Shell>
    );
  }

  const ready = s.status === "ready";
  const done = s.status === "done";
  const waiting = s.status === "uploaded" || s.status === "pending_upload";

  return (
    <Shell>
      <div className="space-y-6 pb-10">
        <section className={cx("pb-enter rounded-card border p-6 text-center shadow-card transition-colors duration-500", ready ? "border-success bg-success-bg" : "border-line bg-surface")}>
          <p className="text-sm font-medium text-ink-2">{s.shopName}</p>
          <p className={cx("tnum my-2 text-[64px] font-bold leading-none tracking-tight", ready ? "text-success-text" : "text-ink")} aria-label={`Token ${s.token ?? "pending"}`}>
            {s.token ?? "—"}
          </p>
          <div className="mt-3 flex justify-center" aria-live="polite">
            {ready ? (
              <span className="pb-pop inline-flex items-center gap-2 rounded-full bg-success-solid px-4 py-2 text-base font-semibold text-on-success"><Icon.check size={18} /> Your prints are ready</span>
            ) : done ? (
              <Pill tone="neutral">Collected. Thanks for printing with Printbox</Pill>
            ) : s.status === "printing" ? (
              <Pill tone="accent" dot pulse>Printing now</Pill>
            ) : (
              <Pill tone="info" dot>{waiting && position ? (position === 1 ? "You're next" : `You're #${position} in line`) : "In the queue"}</Pill>
            )}
          </div>
          {ready && <p className="mt-3 text-[15px] text-success-text">Show token {s.token} at the counter.</p>}
        </section>

        {!done && (
          <section className="rounded-card border border-line bg-surface p-5 shadow-card" aria-labelledby="prog-h">
            <h2 id="prog-h" className="mb-4 text-[13px] font-semibold uppercase tracking-wider text-ink-2">Progress</h2>
            <Timeline status={s.status} position={s.positionInQueue} />
            {waiting && s.shopOnline === false && (
              <p className="mt-4 rounded-lg bg-surface-2 p-3 text-[15px] text-ink-2" data-testid="offline-note">Your files are safely with the shop. They&apos;ll print as soon as the shop&apos;s computer is back online.</p>
            )}
            {notif === "default" && !ready && (
              <Button variant="secondary" className="mt-5 w-full" onClick={() => void enableNotify()}>Notify me when it&apos;s ready</Button>
            )}
            {notif === "granted" && !ready && <p className="mt-4 text-sm text-ink-2">We&apos;ll send a notification when it&apos;s ready, as long as this page stays open.</p>}
          </section>
        )}

        <section className="rounded-card border border-line bg-surface p-5 shadow-card" aria-labelledby="pay-h">
          <h2 id="pay-h" className="sr-only">Payment</h2>
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-base font-semibold">Amount</span>
            <span className="tnum text-[28px] font-bold leading-none">{formatRupees(s.priceP)}</span>
          </div>
          <p className="mt-2 text-[15px] text-ink-2">Pay at the counter when you collect.</p>
        </section>

        <section className="rounded-card border border-line bg-surface p-5 shadow-card" aria-labelledby="ord-h">
          <h2 id="ord-h" className="mb-3 text-[13px] font-semibold uppercase tracking-wider text-ink-2">Order summary</h2>
          <ul className="divide-y divide-line">
            {s.files.map((f) => (
              <li key={f.name} className="flex items-center gap-3 py-2 first:pt-0">
                <span className="text-ink-3"><Icon.file size={20} /></span>
                <span className="min-w-0 flex-1 truncate text-[15px]">{f.name}</span>
                <span className="tnum shrink-0 text-sm text-ink-2">{plural(f.selectedPages, "page")}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <Pill>{plural(s.copies, "copy", "copies")}</Pill>
            <Pill>{s.color ? "Colour" : "Black & white"}</Pill>
            <Pill>{s.duplex ? "Both sides" : "One side"}</Pill>
          </div>
        </section>

        <MyOrders currentKey={statusKey} />

        {err && <Callout tone="warning" role="status">{err}</Callout>}
        <p className="text-center text-[13px] text-ink-2">This page updates by itself. Bookmark it or add it to your home screen.</p>
      </div>
    </Shell>
  );
}
