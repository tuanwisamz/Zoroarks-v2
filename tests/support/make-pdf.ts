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

/**
 * Pages with reading tags for screen readers, as Word writes them. Each page
 * has one paragraph whose replacement text is "<label> tag <number>".
 */
export function taggedPdf({ pages, label }: { pages: number; label: string }) {
  const pdf = new PdfWriter();
  const root = pdf.reserve();
  const tree = pdf.reserve();
  const tags = pdf.reserve();
  const story = pdf.reserve();
  const font = pdf.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const kids: number[] = [];
  const paragraphs: number[] = [];
  for (let index = 0; index < pages; index++) {
    const content = pdf.stream(`/P <</MCID 0>> BDC BT /F1 24 Tf 72 720 Td (${label} page ${index + 1}) Tj ET EMC`);
    const page = pdf.add(
      `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 612 792] /StructParents ${index} /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`,
    );
    kids.push(page);
    paragraphs.push(pdf.add(`<< /Type /StructElem /S /P /P ${story} 0 R /Pg ${page} 0 R /K 0 /ActualText (${label} tag ${index + 1}) >>`));
  }
  const refs = (ids: number[]) => ids.map((id) => `${id} 0 R`).join(" ");
  pdf.set(tree, `<< /Type /Pages /Count ${pages} /Kids [${refs(kids)}] >>`);
  pdf.set(story, `<< /Type /StructElem /S /Document /P ${tags} 0 R /K [${refs(paragraphs)}] >>`);
  pdf.set(tags, `<< /Type /StructTreeRoot /K ${story} 0 R /ParentTree << /Nums [${paragraphs.map((id, index) => `${index} [${id} 0 R]`).join(" ")}] >> >>`);
  pdf.set(root, `<< /Type /Catalog /Pages ${tree} 0 R /Lang (en) /MarkInfo << /Marked true >> /StructTreeRoot ${tags} 0 R >>`);
  return pdf.finish(root);
}

const textAt = (font: string, size: number, x: number, y: number, words: string) => `BT /${font} ${size} Tf ${x} ${y} Td (${words}) Tj ET`;

/**
 * Page 1: a title, a heading, a paragraph with bold words, a link and a highlight, a list, and a table with lines.
 * Page 2: a heading and one sentence. Both pages end with the page number.
 */
export function reportPdf() {
  const pdf = new PdfWriter();
  const root = pdf.reserve();
  const tree = pdf.reserve();
  const pages = [pdf.reserve(), pdf.reserve()] as const;
  const normal = pdf.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const bold = pdf.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const link = pdf.add("<< /Type /Annot /Subtype /Link /Rect [72 616 134 630] /Border [0 0 0] /A << /S /URI /URI (https://example.com/) >> >>");
  const highlight = pdf.add(
    "<< /Type /Annot /Subtype /Highlight /Rect [156 631 240 644] /QuadPoints [156 644 240 644 156 631 240 631] /C [1 1 0] /F 4 >>",
  );
  const columns = [72, 192, 292, 392];
  const rows = [
    ["Region", "Units", "Sales", "Change"],
    ["North", "12", "1,200.50", "+12.5%"],
    ["South", "7", "980.00", "-3.2%"],
  ];
  const table = [
    "0.5 w",
    ...[500, 480, 460, 440].map((y) => `72 ${y} m 492 ${y} l S`),
    ...[...columns, 492].map((x) => `${x} 440 m ${x} 500 l S`),
    ...rows.flatMap((row, index) => row.map((words, column) => textAt(index === 0 ? "B" : "N", 11, columns[column]! + 5, 486 - 20 * index, words))),
  ];
  const contents = [
    [
      textAt("B", 24, 72, 700, "Quarterly report"),
      textAt("B", 16, 72, 664, "Summary"),
      textAt("N", 11, 72, 634, "Sales grew in "),
      textAt("B", 11, 142, 634, "every region"),
      textAt("N", 11, 212, 634, "of the country during this quarter. Read more on our"),
      textAt("N", 11, 72, 620, "own website if you want to know the numbers of last year."),
      textAt("N", 11, 90, 596, "\\225"),
      textAt("N", 11, 108, 596, "First point about the north"),
      textAt("N", 11, 90, 582, "\\225"),
      textAt("N", 11, 108, 582, "Second point about the south"),
      textAt("B", 16, 72, 530, "Figures"),
      ...table,
      textAt("N", 9, 300, 40, "1"),
    ],
    [textAt("B", 16, 72, 700, "Outlook"), textAt("N", 11, 72, 670, "The next quarter looks calm."), textAt("N", 9, 300, 40, "2")],
  ];
  pages.forEach((page, index) => {
    const content = pdf.stream(contents[index]!.join("\n"));
    pdf.set(
      page,
      `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /N ${normal} 0 R /B ${bold} 0 R >> >> /Contents ${content} 0 R ` +
        `/Annots [${index === 0 ? `${link} 0 R ${highlight} 0 R` : ""}] >>`,
    );
  });
  pdf.set(tree, `<< /Type /Pages /Count 2 /Kids [${pages.map((page) => `${page} 0 R`).join(" ")}] >>`);
  pdf.set(root, `<< /Type /Catalog /Pages ${tree} 0 R >>`);
  return pdf.finish(root);
}

/** A page like a scientific paper: a wide title and introduction above two columns of text. */
export function columnsPdf() {
  const pdf = new PdfWriter();
  const root = pdf.reserve();
  const tree = pdf.reserve();
  const normal = pdf.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const bold = pdf.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>");
  const column = (x: number, name: string) =>
    Array.from({ length: 24 }, (_, line) => textAt("N", 10, x, 600 - 13 * line, `${name} column line ${line + 1} has some more words`));
  const content = pdf.stream(
    [
      textAt("B", 22, 72, 700, "A paper about rivers"),
      textAt("N", 10, 72, 660, "This introduction is as wide as the whole page, so it stands above both of the columns, and it"),
      textAt("N", 10, 72, 647, "goes on for a second line before the columns start."),
      ...column(72, "Left"),
      ...column(320, "Right"),
    ].join("\n"),
  );
  const page = pdf.add(
    `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /N ${normal} 0 R /B ${bold} 0 R >> >> /Contents ${content} 0 R >>`,
  );
  pdf.set(tree, `<< /Type /Pages /Count 1 /Kids [${page} 0 R] >>`);
  pdf.set(root, `<< /Type /Catalog /Pages ${tree} 0 R >>`);
  return pdf.finish(root);
}

/** Pages filled by a small gray picture, as a scanner makes them. "hidden" is text that a scanner program put invisibly on every page. */
export function scanPdf({ pages, hidden, textPage }: { pages: number; hidden?: string; textPage?: string }) {
  const pdf = new PdfWriter();
  const root = pdf.reserve();
  const tree = pdf.reserve();
  const font = pdf.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const picture = pdf.stream("80C0A0E0>", "/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /ASCIIHexDecode");
  const contents = Array.from({ length: pages }, () => `q 612 0 0 792 0 0 cm /P Do Q${hidden ? ` BT 3 Tr /F1 12 Tf 72 700 Td (${hidden}) Tj ET` : ""}`);
  if (textPage) contents.push(`BT /F1 12 Tf 72 700 Td (${textPage}) Tj ET`);
  const kids = contents.map((words) =>
    pdf.add(
      `<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> /XObject << /P ${picture} 0 R >> >> /Contents ${pdf.stream(words)} 0 R >>`,
    ),
  );
  pdf.set(tree, `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((kid) => `${kid} 0 R`).join(" ")}] >>`);
  pdf.set(root, `<< /Type /Catalog /Pages ${tree} 0 R >>`);
  return pdf.finish(root);
}
