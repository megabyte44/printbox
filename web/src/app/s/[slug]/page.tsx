import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import UploadForm from "@/components/shop/UploadForm";
import { getDb, schema } from "@/lib/db";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  let name: string | null = null;
  try {
    const db = await getDb();
    const [s] = await db.select({ name: schema.shop.name }).from(schema.shop).where(eq(schema.shop.slug, slug)).limit(1);
    name = s?.name ?? null;
  } catch {
    /* metadata is best-effort */
  }
  const title = name ? `Print at ${name}` : "Send files to print";
  const description = name ? `Send your PDFs to ${name} from your phone. See the price and wait first. Scan. Send. Collect.` : "Send your PDFs to the print shop from your phone.";
  return { title, description, openGraph: { title: `${title} · Printbox`, description }, twitter: { title: `${title} · Printbox`, description } };
}

export default async function ShopPage({ params }: Props) {
  const { slug } = await params;
  return <UploadForm slug={slug} />;
}
