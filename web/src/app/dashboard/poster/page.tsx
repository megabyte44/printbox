import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PosterSheet, qrSvg } from "@/components/dashboard/PosterSheet";
import { PrintButton } from "@/components/dashboard/PrintButton";
import { btnClass } from "@/components/ui/primitives";
import { requireShopPage } from "@/lib/server/pages";
import { pricesOf, publicUrlOf } from "@/lib/server/shops";

export const metadata: Metadata = { title: "Print your poster" };

export default async function PosterPage() {
  const { shop } = await requireShopPage();
  if (!shop.setupComplete) redirect("/dashboard/setup");
  const url = publicUrlOf(shop);
  return (
    <div className="poster-page min-h-dvh px-4 pb-16 print:p-0">
      <div className="no-print mx-auto flex max-w-[210mm] flex-wrap items-center justify-between gap-3 py-5">
        <Link href="/dashboard" className={btnClass("ghost", "-ml-3")}>← Back to dashboard</Link>
        <PrintButton />
      </div>
      <div className="poster-wrap mx-auto max-w-[210mm] print:max-w-none">
        <PosterSheet shopName={shop.name} prices={pricesOf(shop)} svg={await qrSvg(url)} host={url.replace(/^https?:\/\//, "")} />
      </div>
      <p className="no-print mx-auto mt-5 max-w-[210mm] text-center text-sm text-ink-2">In the print dialog, choose A4 and turn off &ldquo;Headers and footers&rdquo;. Pick &ldquo;Save as PDF&rdquo; to keep a copy.</p>
    </div>
  );
}
