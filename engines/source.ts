import type { PDFDocument } from "mupdf";
import { blobSource, bytesSource } from "./byte-source";
import { JobError, toJobError } from "./errors";
import type { Mupdf } from "./mupdf/load";
import { openPdf } from "./mupdf/open";

/** A PDF to work on: a file on disk, or bytes that are already in memory. */
export interface PdfSource {
  data: Blob | Uint8Array;
  password?: string;
}

export type PdfBytes = Uint8Array<ArrayBuffer>;

/** Opens a file that was checked before. Asking for a password now is an error. */
export function openSource(mupdf: Mupdf, { data, password }: PdfSource, item?: number): PDFDocument {
  try {
    const result = openPdf(mupdf, data instanceof Blob ? blobSource(data) : bytesSource(data), password);
    if (result.locked) throw new JobError("wrong-password", item);
    return result.document;
  } catch (error) {
    const problem = toJobError(error, "damaged");
    throw new JobError(problem.code, item, problem.message);
  }
}

/** Saves a document and copies it out of the engine, because the engine's memory is about to go away. */
export function saveDocument(document: PDFDocument, options: string): PdfBytes {
  const saved = document.saveToBuffer(options);
  const bytes = saved.asUint8Array().slice() as PdfBytes;
  saved.destroy();
  return bytes;
}

/**
 * Leaves out unused parts, packs the rest tightly and removes the password.
 * "compact" matters: with plain "garbage", "objstms" still writes parts that
 * nothing uses, such as words from pages that were taken out.
 */
export const SMALL_AND_UNLOCKED = "garbage=compact,compress,objstms,encrypt=none";

/** Writes a clean, unlocked copy of a file, using whatever MuPDF could recover from it. */
export const cleanCopy = (document: PDFDocument): PdfSource => ({ data: saveDocument(document, "garbage,encrypt=none") });

/** Opens a finished file before it is offered, and makes sure that no page is missing. */
export function checkResult(mupdf: Mupdf, bytes: PdfBytes, expectedPages: number) {
  const result = openSource(mupdf, { data: bytes });
  const pages = result.countPages();
  const repaired = result.wasRepaired();
  result.destroy();
  if (pages !== expectedPages || repaired) {
    throw new JobError("incomplete-result", undefined, `expected ${expectedPages} pages, found ${pages}`);
  }
}
