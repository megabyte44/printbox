/** Minimal valid PDF generator (no deps). Optional padding stream makes the file big. */
export function makePdf(pages: number, padBytes = 0): Buffer {
  const objs: Buffer[] = [];
  const kids = Array.from({ length: pages }, (_, i) => `${3 + i} 0 R`).join(" ");
  objs.push(Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"));
  objs.push(Buffer.from(`<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`));
  for (let i = 0; i < pages; i++) {
    objs.push(Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents ${3 + pages + i} 0 R /Resources << >> >>`));
  }
  for (let i = 0; i < pages; i++) {
    const c = `0.5 g 20 20 100 100 re f`;
    objs.push(Buffer.from(`<< /Length ${c.length} >>\nstream\n${c}\nendstream`));
  }
  if (padBytes > 0) {
    objs.push(Buffer.concat([Buffer.from(`<< /Length ${padBytes} >>\nstream\n`), Buffer.alloc(padBytes, 0x20), Buffer.from("\nendstream")]));
  }
  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n")];
  const offsets: number[] = [];
  let pos = parts[0].length;
  objs.forEach((o, i) => {
    offsets.push(pos);
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from("\nendobj\n")]);
    parts.push(b);
    pos += b.length;
  });
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) xref += `${String(o).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${pos}\n%%EOF\n`;
  parts.push(Buffer.from(xref));
  return Buffer.concat(parts);
}
