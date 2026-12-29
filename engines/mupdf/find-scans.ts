import type { PDFDocument } from "mupdf";

/** "all" means that the whole PDF holds no text, "some" that a few of its pages are only pictures. */
export type Scanned = "some" | "all";

/** Looking at more pages than this keeps the user waiting. The pages are spread over the whole file. */
const SAMPLE = 100;
/** A picture this large, compared with its page, is the page itself. */
const PAGE_SHARE = 0.5;

/** Says what a reader finds on one page: letters, only a picture of a page, or nothing. */
function contentOf(document: PDFDocument, index: number): "text" | "scan" | "nothing" {
  const page = document.loadPage(index);
  const text = page.toStructuredText("preserve-images");
  try {
    if (/\S/.test(text.asText())) return "text";
    const [left, top, right, bottom] = page.getBounds();
    let covered = 0;
    text.walk({ onImageBlock: ([x0, y0, x1, y1]) => void (covered += (x1 - x0) * (y1 - y0)) });
    return covered >= PAGE_SHARE * (right - left) * (bottom - top) ? "scan" : "nothing";
  } finally {
    text.destroy();
    page.destroy();
  }
}

/** Finds PDFs without real text, so the user hears about it before the work starts. */
export function findScans(document: PDFDocument): Scanned | undefined {
  const pages = document.countPages();
  const step = Math.max(1, pages / SAMPLE);
  const sample = new Set(Array.from({ length: Math.min(pages, SAMPLE) }, (_, index) => Math.floor(index * step)));
  let scans = 0;
  let text = false;
  const look = (index: number) => {
    try {
      const content = contentOf(document, index);
      if (content === "scan") scans++;
      if (content === "text") text = true;
    } catch {
      // A broken page says nothing about the others.
    }
  };
  sample.forEach(look);
  // Before saying that there is no text at all, every page must be seen.
  for (let index = 0; index < pages && !text; index++) if (!sample.has(index)) look(index);
  if (scans === 0) return undefined;
  return text ? "some" : "all";
}
