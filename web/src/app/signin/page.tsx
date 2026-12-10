import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AuthCard } from "@/components/auth/AuthCard";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { SESSION_COOKIE, shopFromSessionToken } from "@/lib/server/session";

export const metadata: Metadata = { title: "Sign in" };

export default async function Page({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const jar = await cookies();
  if (await shopFromSessionToken(jar.get(SESSION_COOKIE)?.value)) redirect("/dashboard");
  const { error } = await searchParams;
  return (
    <>
      <SiteHeader current="signin" />
      <AuthCard mode="signin" error={error} />
      <SiteFooter />
    </>
  );
}
