import { CREATOR_SITE, CREATOR_WHATSAPP } from "@/lib/creator";

const link = "font-semibold underline-offset-4 hover:text-ink hover:underline";

/** Understated "built by" line for the bottom of public pages. */
export function CreatorCredit() {
  return (
    <p data-testid="creator-credit" className="px-4 pb-6 text-center text-[13px] leading-relaxed text-ink-2">
      Built by Punith
      <span aria-hidden> · </span>
      <a href={CREATOR_SITE} target="_blank" rel="noopener" className={link}>punith.tech</a>
      <span aria-hidden> · </span>
      <a href={`https://wa.me/91${CREATOR_WHATSAPP}`} target="_blank" rel="noopener" aria-label={`WhatsApp Punith on +91 ${CREATOR_WHATSAPP}`} className={link}>WhatsApp +91 {CREATOR_WHATSAPP}</a>
    </p>
  );
}
