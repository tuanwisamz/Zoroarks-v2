import type { PDFDocument } from "mupdf";
import type { ByteSource } from "../byte-source";
import { JobError, toJobError } from "../errors";
import { findScans, type Scanned } from "./find-scans";
import type { Mupdf } from "./load";

const HEADER_AREA = 1024;

function hasPdfHeader(source: ByteSource): boolean {
  const start = new TextDecoder("latin1").decode(source.read(0, Math.min(HEADER_AREA, source.size)));
  return start.includes("%PDF-");
}

export type OpenResult = { locked: true } | { locked: false; document: PDFDocument };

/** Opens a PDF, reading only the parts it needs. Reports a locked file instead of failing. */
export function openPdf(mupdf: Mupdf, source: ByteSource, password?: string): OpenResult {
  if (source.size === 0) throw new JobError("empty-file");
  if (!hasPdfHeader(source)) throw new JobError("not-pdf");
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
    if (document.needsPassword()) {
      if (password === undefined) return { locked: true };
      if (document.authenticatePassword(password) === 0) throw new JobError("wrong-password");
    }
    const pdf = document.asPDF();
    if (!pdf || pdf.countPages() < 1) throw new JobError("damaged");
    return { locked: false, document: pdf };
  } catch (error) {
    throw toJobError(error, "damaged");
  }
}

export interface PdfFacts {
  locked: boolean;
  pages: number;
  /** The file was damaged, and the engine rebuilt what it could. */
  repaired: boolean;
  /** Only known when it was asked for. */
  scanned?: Scanned;
}

export function inspectPdf(mupdf: Mupdf, source: ByteSource, password?: string, lookForScans = false): PdfFacts {
  const result = openPdf(mupdf, source, password);
  if (result.locked) return { locked: true, pages: 0, repaired: false };
  const { document } = result;
  // Reading every page object finds damage that the page count alone hides.
  const pages = document.countPages();
  for (let index = 0; index < pages; index++) {
    if (!document.findPage(index).isDictionary()) throw new JobError("damaged");
  }
  const repaired = document.wasRepaired();
  const scanned = lookForScans ? findScans(document) : undefined;
  document.destroy();
  return { locked: false, pages, repaired, ...(scanned && { scanned }) };
}
