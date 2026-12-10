/** Browser-only helpers. pdfjs-dist is imported lazily so it never runs during SSR. */
export async function hasPdfMagic(file: File): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  return String.fromCharCode(...head) === "%PDF-";
}

async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  }
  return pdfjs;
}

export interface PdfInfo {
  pages: number;
  /** data: URL of the rendered first page (null if rendering failed; the page count is still valid). */
  thumb: string | null;
}

/** Counts pages and renders a small first-page thumbnail with one pdf.js document load. */
export async function inspectPdf(file: File, thumbWidth = 120): Promise<PdfInfo> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise;
    let thumb: string | null = null;
    try {
      const page = await doc.getPage(1);
      const base = page.getViewport({ scale: 1 });
      const dpr = Math.min(typeof window === "undefined" ? 1 : window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: (thumbWidth * dpr) / base.width });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        thumb = canvas.toDataURL("image/jpeg", 0.8);
      }
    } catch {
      thumb = null;
    }
    return { pages: doc.numPages, thumb };
  } finally {
    await task.destroy();
  }
}
