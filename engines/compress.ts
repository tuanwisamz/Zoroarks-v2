import { JobError } from "./errors";
import type { Mupdf } from "./mupdf/load";
import { shrinkPictures, type CompressLevel } from "./mupdf/shrink-pictures";
import { checkResult, openSource, saveDocument, SMALL_AND_UNLOCKED, type PdfBytes, type PdfSource } from "./source";

/** Less than this is not worth a new file. */
const LEAST_SAVING = 0.02;

/** Makes a smaller copy of a PDF, or says that it cannot get smaller. */
export function compressPdf(
  mupdf: Mupdf,
  input: PdfSource,
  level: CompressLevel,
  onPercent: (percent: number) => void,
): { bytes: PdfBytes; pages: number } {
  const document = openSource(mupdf, input);
  const pages = document.countPages();
  shrinkPictures(mupdf, document, level, (percent) => onPercent(Math.round(percent * 0.8)));

  // Someone may still type letters into a form that the file does not use yet.
  const hasForm = document.getTrailer().get("Root", "AcroForm", "Fields").length > 0;
  if (!hasForm) {
    try {
      document.subsetFonts();
    } catch {
      // The fonts then stay complete, which only costs some space.
    }
  }
  const bytes = saveDocument(document, `${SMALL_AND_UNLOCKED},compress-fonts,compress-images,compression-effort=100`);
  document.destroy();
  onPercent(90);
  const before = input.data instanceof Blob ? input.data.size : input.data.byteLength;
  if (bytes.byteLength > before * (1 - LEAST_SAVING)) throw new JobError("not-smaller");
  checkResult(mupdf, bytes, pages);
  onPercent(100);
  return { bytes, pages };
}
