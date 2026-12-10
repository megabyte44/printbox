import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, eq, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { Logo } from "@/components/Logo";
import { AutoRefresh } from "@/components/dashboard/AutoRefresh";
import { CodeCard } from "@/components/dashboard/CodeCard";
import { CopyButton } from "@/components/dashboard/CopyButton";
import { DevicesCard } from "@/components/dashboard/DevicesCard";
import { PosterSheet, qrSvg } from "@/components/dashboard/PosterSheet";
import { ShopSettingsForm } from "@/components/dashboard/ShopSettingsForm";
import { SignOutButton } from "@/components/dashboard/SignOutButton";
import { Icon, Pill, btnClass, cx } from "@/components/ui/primitives";
import { timeAgo } from "@/lib/client/format";
import { getDb, schema } from "@/lib/db";
import { HEARTBEAT_MS } from "@/lib/env";
import { currentCode, requireShopPage, sessionShopId } from "@/lib/server/pages";
import { StorageCard } from "@/components/dashboard/StorageCard";
import { effectiveStatus, pricesOf, publicUrlOf, storageOf } from "@/lib/server/shops";

export const metadata: Metadata = { title: "Dashboard" };

const DOWNLOAD_URL = process.env.NEXT_PUBLIC_APP_DOWNLOAD_URL || "https://github.com/megabyte44/printbox/releases/latest/download/Printbox-Setup.exe";

function Card({ id, n, title, desc, children, className }: { id?: string; n?: number; title: string; desc?: string; children: React.ReactNode; className?: string }) {
  return (
    <section id={id} className={cx("scroll-mt-4 rounded-card border border-line bg-surface p-5 shadow-card sm:p-6", className)} aria-labelledby={`h-${title.replace(/\W+/g, "-")}`}>
      <div className="flex items-start gap-3">
        {n !== undefined && <span aria-hidden className="tnum flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-bold text-accent-ink">{n}</span>}
        <div className="min-w-0">
          <h2 id={`h-${title.replace(/\W+/g, "-")}`} className="text-[18px] font-bold leading-8 tracking-tight">{title}</h2>
          {desc && <p className="text-[15px] text-ink-2">{desc}</p>}
        </div>
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export default async function DashboardPage() {
  // The session token already carries the shop id, so devices and the code lookup run alongside the shop read.
  const shopId = await sessionShopId();
  const [{ shop }, devices, code] = await Promise.all([
    requireShopPage(),
    shopId ? getDb().then((db) => db.select().from(schema.device).where(and(eq(schema.device.shopId, shopId), isNull(schema.device.revokedAt))).orderBy(asc(schema.device.createdAt))) : [],
    shopId ? getDb().then((db) => currentCode(db, shopId)) : null,
  ]);
  if (!shop.setupComplete) redirect("/dashboard/setup");
  const now = new Date();
  const status = effectiveStatus(shop);
  const url = publicUrlOf(shop);
  const svg = await qrSvg(url);
  const host = url.replace(/^https?:\/\//, "");
  const rows = devices.map((d) => ({
    id: d.id,
    name: d.name,
    online: d.lastSeenAt !== null && now.getTime() - d.lastSeenAt.getTime() <= HEARTBEAT_MS,
    lastSeen: d.lastSeenAt === null ? "Not seen yet" : now.getTime() - d.lastSeenAt.getTime() <= HEARTBEAT_MS ? "Online now" : `Last seen ${timeAgo(d.lastSeenAt, now)}`,
  }));

  const storage = storageOf(shop);

  const tone = status === "open" ? "success" : status === "paused" ? "warning" : "neutral";
  const statusTitle = status === "open" ? "Your shop is open" : status === "paused" ? "New orders are paused" : "Your shop is closed";
  const statusText =
    status === "open" ? "Students who scan your QR can send files right now."
      : status === "paused" ? "The app is running but not taking new orders. Switch back to Open in the app."
        : devices.length === 0 ? "Connect the Printbox app below to start taking orders."
          : "Open the Printbox app to start taking orders.";

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-20">
      <AutoRefresh />
      <header className="flex h-16 items-center justify-between gap-3">
        <Link href="/dashboard" aria-label="Printbox dashboard" className="rounded-lg"><Logo size={30} /></Link>
        <div className="flex min-w-0 items-center gap-2">
          {shop.googleEmail && <span className="hidden min-w-0 truncate text-sm text-ink-2 sm:block">{shop.googleEmail}</span>}
          <SignOutButton />
        </div>
      </header>

      <main className="mt-2">
        <h1 className="truncate text-[28px] font-bold leading-tight tracking-tight sm:text-[34px]">{shop.name}</h1>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          {storage.message && (
            <Card title="Fix needed: Google Drive" desc="Students can't send files until this is fixed." className="md:col-span-2 !border-danger">
              <StorageCard status={storage.status} message={storage.message} />
            </Card>
          )}

          <Card title="Shop status" className="md:col-span-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <Pill tone={tone} dot pulse={status === "open"}>{status === "open" ? "Open" : status === "paused" ? "Paused" : "Closed"}</Pill>
              <div>
                <p className="font-semibold">{statusTitle}</p>
                <p className="text-[15px] text-ink-2">{statusText}</p>
                <p className="mt-1 text-sm text-ink-2">Orders are accepted even while the app is closed. They appear when you open it.</p>
              </div>
            </div>
          </Card>

          <Card n={1} title="Download Printbox for Windows" desc="Install it on the computer that's connected to your printer.">
            <a href={DOWNLOAD_URL} className={btnClass("primary", "w-full")} data-testid="download">
              <Icon.upload size={20} /> Download for Windows
            </a>
            <p className="mt-3 text-[13px] text-ink-2">Windows 10/11 · 13 MB. Printbox prints PDFs silently, so keep your usual printer set as installed.</p>
          </Card>

          <Card id="activation-code" n={2} title="Enter your activation code" desc="Open the app and type this code. It links the app to your shop.">
            <CodeCard initial={code ? { code: code.code, expiresAt: code.expiresAt.toISOString() } : null} />
          </Card>

          <Card title="New computer or lost your PC?" desc="Your shop link, QR poster, prices and waiting orders stay the same." className="md:col-span-2">
            <ol className="space-y-3 text-[15px]" data-testid="new-computer-help">
              <li className="flex gap-3"><span aria-hidden className="tnum flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-2 text-sm font-bold">1</span>
                <span>Install Printbox on the new computer. <a href={DOWNLOAD_URL} className="font-semibold text-accent underline-offset-4 hover:underline">Download for Windows</a></span></li>
              <li className="flex gap-3"><span aria-hidden className="tnum flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-2 text-sm font-bold">2</span>
                <span>Click <a href="#activation-code" className="font-semibold text-accent underline-offset-4 hover:underline">Get a new code</a> above, then type it into the app.</span></li>
              <li className="flex gap-3"><span aria-hidden className="tnum flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-2 text-sm font-bold">3</span>
                <span>Disconnect the old computer under <a href="#connected-computers" className="font-semibold text-accent underline-offset-4 hover:underline">Connected computers</a> so it can&apos;t take orders.</span></li>
            </ol>
          </Card>

          <Card n={3} title="Stick the QR poster on your counter" desc="Students scan it to send files. No app needed on their side." className="md:col-span-2">
            <div className="grid items-center gap-6 md:grid-cols-[minmax(0,300px)_1fr]">
              <div className="mx-auto w-full max-w-[300px]" aria-hidden>
                <PosterSheet shopName={shop.name} prices={pricesOf(shop)} svg={svg} host={host} />
              </div>
              <div>
                <p className="text-[13px] font-semibold uppercase tracking-wider text-ink-2">Your shop link</p>
                <p className="mt-1 break-all rounded-btn bg-surface-2 px-4 py-3 font-mono text-[15px]" data-testid="shop-link">{url}</p>
                <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                  <Link href="/dashboard/poster" target="_blank" className={btnClass("primary")}>Print poster</Link>
                  <CopyButton text={url} label="Copy shop link" />
                </div>
                <p className="mt-3 text-[13px] text-ink-2">The poster is A4 and print-ready. Choose &ldquo;Save as PDF&rdquo; to keep a copy.</p>
              </div>
            </div>
          </Card>

          <Card id="connected-computers" title="Connected computers" desc="Every computer running Printbox with your code.">
            <DevicesCard devices={rows} />
          </Card>

          <Card title="Shop name and prices" desc="Students see these before they send anything.">
            <ShopSettingsForm mode="dashboard" initial={{ name: shop.name, prices: pricesOf(shop) }} />
          </Card>
        </div>
      </main>
    </div>
  );
}
