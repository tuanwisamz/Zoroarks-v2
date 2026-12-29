import type { PDFDocument, PDFObject } from "mupdf";
import { blobSource, bytesSource, type ByteSource } from "./byte-source";
import { JobError, toJobError } from "./errors";
import type { Mupdf } from "./mupdf/load";
import { inspectPdf, type PdfFacts } from "./mupdf/open";
import { checkResult, saveDocument, SMALL_AND_UNLOCKED, type PdfBytes, type PdfSource } from "./source";

export interface RepairResult {
  bytes: PdfBytes;
  pages: number;
  /** False when nothing was wrong with the file. */
  damaged: boolean;
  /** Pages that were found, but whose content is gone. */
  emptyPages: number;
}

const SEARCH_AREA = 1024 * 1024;
/** What an object in a PDF starts with, such as "12 0 obj". */
const objectStart = /(?:^|\s)(\d{1,9})\s+\d{1,5}\s+obj\b/;
const sourceOf = ({ data }: PdfSource): ByteSource => (data instanceof Blob ? blobSource(data) : bytesSource(data));
// Not TextDecoder: its "latin1" changes some bytes.
const asText = (bytes: Uint8Array) => {
  let text = "";
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192));
  return text;
};

/** Checks a file for the Repair tool, where a damaged file is welcome. Zero pages means: not known yet. */
export function inspectForRepair(mupdf: Mupdf, source: ByteSource, password?: string): PdfFacts {
  try {
    return inspectPdf(mupdf, source, password);
  } catch (error) {
    const problem = toJobError(error);
    const lostHeader = problem.code === "not-pdf" && objectStart.test(asText(source.read(0, Math.min(SEARCH_AREA, source.size))));
    if (problem.code === "damaged" || lostHeader) return { locked: false, pages: 0, repaired: true };
    throw problem;
  }
}

function pageCount(document: PDFDocument): number {
  try {
    const pages = document.countPages();
    for (let index = 0; index < pages; index++) if (!document.findPage(index).isDictionary()) return 0;
    return pages;
  } catch {
    return 0;
  }
}

/** Settings a page takes from the list above it, which is about to be replaced. */
const INHERITED = ["MediaBox", "CropBox", "Rotate", "Resources"];

/** Searches the whole file for pages and writes a new page list with all of them. */
function collectPages(document: PDFDocument): number {
  const pages: PDFObject[] = [];
  const count = document.countObjects();
  for (let number = 1; number < count; number++) {
    try {
      const found = document.newIndirect(number);
      if (found.isDictionary() && found.get("Type").isName() && found.get("Type").asName() === "Page") pages.push(found);
    } catch {
      // This part is beyond repair. Others may be fine.
    }
  }
  if (pages.length === 0) return 0;
  const tree = document.addObject({ Type: document.newName("Pages"), Count: pages.length });
  const kids = document.newArray();
  for (const page of pages) {
    for (const key of INHERITED) {
      try {
        const value = page.getInheritable(key);
        if (!value.isNull()) page.put(key, value);
      } catch {
        // The list above this page is damaged as well.
      }
    }
    if (!page.get("MediaBox").isArray()) page.put("MediaBox", [0, 0, 612, 792]);
    page.put("Parent", tree);
    kids.push(page);
  }
  tree.put("Kids", kids);
  const trailer = document.getTrailer();
  const root = trailer.get("Root");
  // Bookmarks and forms survive when the main list of the file does.
  if (root.isDictionary()) root.put("Pages", tree);
  else trailer.put("Root", document.addObject({ Type: document.newName("Catalog"), Pages: tree }));
  return pages.length;
}

/** Adds a header and an empty page list, so the engine accepts a file that has lost its own. */
function withNewFrame({ data }: PdfSource): Uint8Array {
  const everything = data instanceof Blob ? new Uint8Array(new FileReaderSync().readAsArrayBuffer(data)) : data;
  const text = asText(everything);
  // A half-written part at the end would swallow what is added after it.
  const lastWhole = text.lastIndexOf("endobj");
  const old = everything.slice(0, lastWhole < 0 ? everything.length : lastWhole + "endobj".length);
  let highest = 0;
  for (const [, number] of text.matchAll(new RegExp(objectStart, "g"))) highest = Math.max(highest, Number(number));
  const [catalog, tree] = [highest + 1, highest + 2];
  const encoder = new TextEncoder();
  const start = encoder.encode("%PDF-1.7\n");
  const end = encoder.encode(
    `\n${tree} 0 obj\n<< /Type /Pages /Count 0 /Kids [] >>\nendobj\n` +
      `${catalog} 0 obj\n<< /Type /Catalog /Pages ${tree} 0 R >>\nendobj\ntrailer\n<< /Size ${tree + 1} /Root ${catalog} 0 R >>\n`,
  );
  const all = new Uint8Array(start.length + old.length + end.length);
  all.set(start);
  all.set(old, start.length);
  all.set(end, start.length + old.length);
  return all;
}

function open(mupdf: Mupdf, source: ByteSource, password?: string): PDFDocument | undefined {
  try {
    const stream = new mupdf.Stream({
      fileSize: () => source.size,
      read(memory, offset, length, position) {
        const part = source.read(position, length);
        memory.set(part, offset);
        return part.byteLength;
      },
      close() {},
    });
    const document = mupdf.Document.openDocument(stream, "application/pdf");
    if (document.needsPassword() && (password === undefined || document.authenticatePassword(password) === 0)) throw new JobError("wrong-password");
    return document.asPDF() ?? undefined;
  } catch (error) {
    const problem = toJobError(error, "damaged");
    if (problem.code === "damaged") return undefined;
    throw problem;
  }
}

function countEmptyPages(document: PDFDocument): number {
  let empty = 0;
  for (let index = 0; index < document.countPages(); index++) {
    const content = document.findPage(index).get("Contents");
    const parts = content.isArray() ? Array.from({ length: content.length }, (_, part) => content.get(part)) : [content];
    // A page without any content entry is blank on purpose.
    if (!content.isNull() || content.isIndirect()) if (!parts.some((part) => part.isStream())) empty++;
  }
  return empty;
}

/** Writes a sound copy with every page that can still be found, trying harder each time. */
export function repairPdf(mupdf: Mupdf, input: PdfSource, onPercent: (percent: number) => void): RepairResult {
  const source = sourceOf(input);
  const attempts: { open: () => PDFDocument | undefined; count: (document: PDFDocument) => number }[] = [
    { open: () => open(mupdf, source, input.password), count: pageCount },
    { open: () => open(mupdf, source, input.password), count: collectPages },
    { open: () => open(mupdf, bytesSource(withNewFrame(input))), count: collectPages },
  ];
  for (const [index, attempt] of attempts.entries()) {
    onPercent(10 + index * 25);
    const document = attempt.open();
    if (!document) continue;
    try {
      const pages = attempt.count(document);
      if (pages === 0) continue;
      const emptyPages = countEmptyPages(document);
      if (emptyPages === pages) continue;
      // The engine forgives something else before the header, but other programs may not.
      const damaged = index > 0 || emptyPages > 0 || document.wasRepaired() || !asText(source.read(0, 5)).startsWith("%PDF-");
      const bytes = saveDocument(document, SMALL_AND_UNLOCKED);
      checkResult(mupdf, bytes, pages);
      onPercent(100);
      return { bytes, pages, damaged, emptyPages };
    } catch (error) {
      const { code } = toJobError(error, "damaged");
      if (code !== "damaged" && code !== "incomplete-result") throw error;
    } finally {
      document.destroy();
    }
  }
  throw new JobError("beyond-repair");
}
