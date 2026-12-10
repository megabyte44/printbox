import { ImageResponse } from "next/og";

export const alt = "Printbox: Scan. Send. Collect.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 96, background: "#F6F7F9", color: "#0F172A" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
          <div style={{ width: 120, height: 120, borderRadius: 30, background: "#4F46E5", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <div style={{ width: 52, height: 68, background: "#fff", borderRadius: 8 }} />
          </div>
          <div style={{ fontSize: 96, fontWeight: 700, letterSpacing: -3 }}>Printbox</div>
        </div>
        <div style={{ marginTop: 48, fontSize: 52, color: "#475569" }}>Scan. Send. Collect.</div>
        <div style={{ marginTop: 16, fontSize: 32, color: "#475569" }}>Send your PDFs to the print shop from your phone.</div>
      </div>
    ),
    size,
  );
}
