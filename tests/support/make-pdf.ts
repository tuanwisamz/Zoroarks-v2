/**
 * Writes small PDFs by hand, without any engine, so a mistake in an engine
 * cannot hide in the test files as well.
 */
const encoder = new TextEncoder();

class PdfWriter {
  private objects: string[] = [];

  /** Reserves a number, so objects can point at each other. */
  reserve(): number {
    this.objects.push("null");
    return this.objects.length;
  }

  set(id: number, body: string): number {
    this.objects[id - 1] = body;
    return id;
  }

  add(body: string): number {
    return this.set(this.reserve(), body);
  }

  stream(content: string, extra = ""): number {
    return this.add(`<< /Length ${encoder.encode(content).length} ${extra} >>\nstream\n${content}\nendstream`);
  }

  finish(root: number): Uint8Array<ArrayBuffer> {
    const parts = ["%PDF-1.7\n"];
    let position = encoder.encode(parts[0]).length;
    const offsets = this.objects.map((body, index) => {
      const offset = position;
      const part = `${index + 1} 0 obj\n${body}\nendobj\n`;
      parts.push(part);
      position += encoder.encode(part).length;
      return offset;
    });
    parts.push(
      `xref\n0 ${this.objects.length + 1}\n0000000000 65535 f \n`,
      ...offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`),
      `trailer\n<< /Size ${this.objects.length + 1} /Root ${root} 0 R >>\nstartxref\n${position}\n%%EOF\n`,
    );
    return encoder.encode(parts.join(""));
  }
}

export interface PlainOptions {
  pages: number;
  label: string;
  /** Page rotation in degrees. */
  rotate?: number;
  cropBox?: [number, number, number, number];
}

/** Pages that each show "<label> page <number>". */
export function plainPdf({ pages, label, rotate, cropBox }: PlainOptions) {
  const pdf = new PdfWriter();
  const root = pdf.reserve();
  const tree = pdf.reserve();
  const font = pdf.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const kids: number[] = [];
  for (let number = 1; number <= pages; number++) {
    const content = pdf.stream(`BT /F1 24 Tf 72 720 Td (${label} page ${number}) Tj ET`);
    const extra = `${rotate ? `/Rotate ${rotate}` : ""} ${cropBox ? `/CropBox [${cropBox.join(" ")}]` : ""}`;
    kids.push(
      pdf.add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 612 792] ${extra} /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`),
    );
  }
  pdf.set(tree, `<< /Type /Pages /Count ${pages} /Kids [${kids.map((kid) => `${kid} 0 R`).join(" ")}] >>`);
  pdf.set(root, `<< /Type /Catalog /Pages ${tree} 0 R >>`);
  return pdf.finish(root);
}

/**
 * Three pages with everything a merge can lose:
 * page 1: web link, link to page 3, link by name to page 2, highlight
 * page 2: a form field called "name" holding the given value
 * bookmarks: "<label> start" (page 1) with "<label> end" (page 3) inside it
 */
export function richPdf({ label, value }: { label: string; value: string }) {
  const pdf = new PdfWriter();
  const root = pdf.reserve();
  const tree = pdf.reserve();
  const pages = [pdf.reserve(), pdf.reserve(), pdf.reserve()] as const;
  const font = pdf.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");

  const webLink = pdf.add(
    "<< /Type /Annot /Subtype /Link /Rect [72 600 200 620] /Border [0 0 0] /A << /S /URI /URI (https://example.com/) >> >>",
  );
  const pageLink = pdf.add(
    `<< /Type /Annot /Subtype /Link /Rect [72 560 200 580] /Border [0 0 0] /Dest [${pages[2]} 0 R /XYZ 0 792 0] >>`,
  );
  const namedLink = pdf.add(
    "<< /Type /Annot /Subtype /Link /Rect [72 520 200 540] /Border [0 0 0] /A << /S /GoTo /D (chapter) >> >>",
  );
  const highlight = pdf.add(
    "<< /Type /Annot /Subtype /Highlight /Rect [72 715 200 745] /QuadPoints [72 745 200 745 72 715 200 715] /C [1 1 0] /F 4 /Contents (note) >>",
  );
  const look = pdf.stream(
    `/Tx BMC q BT /Helv 12 Tf 2 6 Td (${value}) Tj ET Q EMC`,
    `/Type /XObject /Subtype /Form /BBox [0 0 200 20] /Resources << /Font << /Helv ${font} 0 R >> >>`,
  );
  const field = pdf.add(
    `<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /V (${value}) /DA (/Helv 12 Tf 0 g) /F 4 /Rect [72 600 272 620] /P ${pages[1]} 0 R /AP << /N ${look} 0 R >> >>`,
  );

  const annotations = [[webLink, pageLink, namedLink, highlight], [field], []];
  pages.forEach((page, index) => {
    const content = pdf.stream(`BT /F1 24 Tf 72 720 Td (${label} page ${index + 1}) Tj ET`);
    const list = (annotations[index] ?? []).map((id) => `${id} 0 R`).join(" ");
    pdf.set(
      page,
      `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R /Annots [${list}] >>`,
    );
  });
  pdf.set(tree, `<< /Type /Pages /Count 3 /Kids [${pages.map((page) => `${page} 0 R`).join(" ")}] >>`);

  const outlines = pdf.reserve();
  const start = pdf.reserve();
  const end = pdf.reserve();
  pdf.set(outlines, `<< /Type /Outlines /First ${start} 0 R /Last ${start} 0 R /Count 2 >>`);
  pdf.set(start, `<< /Title (${label} start) /Parent ${outlines} 0 R /Dest [${pages[0]} 0 R /Fit] /First ${end} 0 R /Last ${end} 0 R /Count 1 >>`);
  pdf.set(end, `<< /Title (${label} end) /Parent ${start} 0 R /Dest [${pages[2]} 0 R /XYZ 0 500 0] >>`);

  pdf.set(
    root,
    `<< /Type /Catalog /Pages ${tree} 0 R /Outlines ${outlines} 0 R ` +
      `/Names << /Dests << /Names [(chapter) [${pages[1]} 0 R /Fit]] >> >> ` +
      `/AcroForm << /Fields [${field} 0 R] /DA (/Helv 12 Tf 0 g) /DR << /Font << /Helv ${font} 0 R >> >> >> >>`,
  );
  return pdf.finish(root);
}
