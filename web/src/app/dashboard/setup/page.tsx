import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/Logo";
import { ShopSettingsForm } from "@/components/dashboard/ShopSettingsForm";
import { requireShopPage } from "@/lib/server/pages";
import { pricesOf } from "@/lib/server/shops";

export const metadata: Metadata = { title: "Set up your shop" };

export default async function SetupPage() {
  const { shop } = await requireShopPage();
  if (shop.setupComplete) redirect("/dashboard");
  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-16">
      <header className="flex h-16 items-center">
        <Link href="/" aria-label="Printbox home" className="rounded-lg"><Logo size={30} /></Link>
      </header>
      <main className="pb-enter mt-4">
        <p className="inline-flex rounded-full bg-accent-2 px-3 py-1 text-sm font-semibold text-accent">Last step before you&apos;re live</p>
        <h1 className="mt-4 text-[28px] font-bold leading-tight tracking-tight sm:text-[34px]">Set up your shop</h1>
        <p className="mt-2 text-ink-2">Name your shop and set your prices. Next you&apos;ll get your activation code and a QR poster to stick on the counter.</p>
        <div className="mt-6 rounded-card border border-line bg-surface p-5 shadow-card sm:p-6">
          <ShopSettingsForm mode="setup" initial={{ name: "", prices: pricesOf(shop) }} />
        </div>
      </main>
    </div>
  );
}
