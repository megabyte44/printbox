import QRCode from "qrcode";
import { LogoMark } from "@/components/Logo";
import { formatRupees, type Prices } from "@/lib/price";

export async function qrSvg(url: string): Promise<string> {
  return QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#0f172a", light: "#0000" } });
}

const STEPS = [
  { t: "Scan", d: "Point your phone camera at the code", i: <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16" /> },
  { t: "Upload", d: "Pick your PDFs, pages and options", i: <path d="M12 16V4M7 9l5-5 5 5M5 20h14" /> },
  { t: "Collect", d: "Get a token, pick up when it's ready", i: <path d="M5 12.5l4.5 4.5L19 7.5" /> },
];

/**
 * A4 poster. Everything is sized in container-query units so the same markup renders as a small dashboard preview
 * and at full size when printed.
 */
export function PosterSheet({ shopName, prices, svg, host }: { shopName: string; prices: Prices; svg: string; host: string }) {
  const rows: [string, string, number, number][] = [
    ["Black & white", "", prices.bwSingleP, prices.bwDoubleP],
    ["Colour", "", prices.colorSingleP, prices.colorDoubleP],
  ];
  return (
    <div className="poster-sheet pb-light relative mx-auto w-full overflow-hidden rounded-[2cqw] bg-white shadow-raised" style={{ containerType: "inline-size", aspectRatio: "210 / 297" }}>
      <div className="absolute inset-x-0 top-0 h-[2.2cqw] bg-accent" aria-hidden />
      <div className="poster-body flex h-full flex-col items-center overflow-hidden px-[7cqw] pb-[4cqw] pt-[5.5cqw] text-center" style={{ fontSize: "2cqw" }}>
        <div className="flex items-center gap-[1.4cqw]">
          <LogoMark size={64} className="h-[5cqw] w-[5cqw]" />
          <span className="font-semibold tracking-tight" style={{ fontSize: "3.4cqw" }}>Printbox</span>
        </div>

        <h2 className="mt-[3cqw] line-clamp-2 max-w-full shrink-0 break-words font-bold leading-[1.08] tracking-tight" style={{ fontSize: shopName.length > 32 ? "5.2cqw" : shopName.length > 22 ? "6.4cqw" : "8.4cqw" }}>{shopName}</h2>
        <p className="mt-[1.4cqw] font-medium text-ink-2" style={{ fontSize: "3cqw" }}>Print from your phone. No app, no pen drive.</p>

        <div className="mt-[3cqw] shrink-0 rounded-[4cqw] border-[0.7cqw] border-accent bg-white p-[3cqw] shadow-card">
          <div className="aspect-square w-[38cqw] [&>svg]:h-full [&>svg]:w-full" role="img" aria-label={`QR code for ${shopName}`} dangerouslySetInnerHTML={{ __html: svg }} />
        </div>
        <p className="mt-[1.6cqw] font-semibold text-accent" style={{ fontSize: "2.6cqw" }}>Scan to send your files</p>

        <ol className="mt-[2.8cqw] grid shrink-0 w-full grid-cols-3 gap-[2.4cqw]">
          {STEPS.map((s, n) => (
            <li key={s.t} className="flex flex-col items-center rounded-[2.4cqw] bg-accent-2 px-[1.6cqw] py-[2.2cqw]">
              <span className="flex h-[6.4cqw] w-[6.4cqw] items-center justify-center rounded-full bg-accent text-accent-ink">
                <svg className="h-[3.4cqw] w-[3.4cqw]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{s.i}</svg>
              </span>
              <span className="mt-[1.2cqw] font-bold" style={{ fontSize: "3cqw" }}>{n + 1}. {s.t}</span>
              <span className="mt-[0.4cqw] leading-snug text-ink-2" style={{ fontSize: "1.8cqw" }}>{s.d}</span>
            </li>
          ))}
        </ol>

        <div className="mt-[2.8cqw] w-full shrink-0 rounded-[2.4cqw] border border-line">
          <div className="grid grid-cols-[1.3fr_1fr_1fr] px-[3cqw] py-[1.2cqw] font-semibold uppercase tracking-wider text-ink-2" style={{ fontSize: "1.6cqw" }}>
            <span>Price per page</span><span>One side</span><span>Both sides</span>
          </div>
          {rows.map(([label, , single, double]) => (
            <div key={label} className="grid grid-cols-[1.3fr_1fr_1fr] items-center border-t border-line px-[3cqw] py-[1.2cqw]">
              <span className="text-left font-semibold" style={{ fontSize: "2.6cqw" }}>{label}</span>
              <span className="tnum font-bold" style={{ fontSize: "3cqw" }}>{formatRupees(single)}</span>
              <span className="tnum font-bold" style={{ fontSize: "3cqw" }}>{formatRupees(double)}</span>
            </div>
          ))}
        </div>

        <div className="mt-auto shrink-0 pt-[1.6cqw]">
          <p className="font-medium text-ink-2" style={{ fontSize: "2cqw" }}>Pay at the counter when you collect. Your files are deleted automatically after printing.</p>
          <p className="mt-[0.8cqw] font-semibold text-ink-3" style={{ fontSize: "1.8cqw" }}>{host}</p>
        </div>
      </div>
    </div>
  );
}
