import { toJobError } from "./errors";
import type { Mupdf } from "./mupdf/load";
import { hasNavigation, restoreNavigation } from "./mupdf/restore-navigation";
import { joinPdfs } from "./qpdf/join";
import type { QpdfWithOutput } from "./qpdf/load";
import { checkResult, cleanCopy, openSource, saveDocument, type PdfBytes, type PdfSource } from "./source";

export type MergeStage = "joining" | "restoring" | "checking";

export interface MergeResult {
  bytes: PdfBytes;
  pages: number;
  /** True when the files are joined, but bookmarks could not be carried over. */
  bookmarksLost: boolean;
}

/** Joins PDFs in the given order, then opens the result and counts its pages. */
export async function mergePdfs(
  mupdf: Mupdf,
  /** A second attempt starts a new one, because a failed run may leave files behind. */
  newQpdf: () => Promise<QpdfWithOutput>,
  inputs: PdfSource[],
  onProgress: (stage: MergeStage, percent: number) => void,
): Promise<MergeResult> {
  const sources = inputs.map((input, index) => {
    const document = openSource(mupdf, input, index);
    return { document, pages: document.countPages(), navigation: hasNavigation(document) };
  });
  const expected = sources.reduce((total, source) => total + source.pages, 0);

  // qpdf rejects damaged files that MuPDF can recover, so it gets a clean copy of those.
  const prepared = inputs.map((input, index) => {
    const document = sources[index]?.document;
    return document?.wasRepaired() ? cleanCopy(document) : input;
  });
  const join = async (): Promise<PdfBytes> => {
    try {
      return joinPdfs(await newQpdf(), prepared, (percent) => onProgress("joining", Math.round(percent * 0.7)));
    } catch (error) {
      const { code, item } = toJobError(error);
      const document = item === undefined ? undefined : sources[item]?.document;
      // Each file gets one second chance: once rewritten, it is no longer the original input.
      if (code !== "damaged" || item === undefined || !document || prepared[item] !== inputs[item]) throw error;
      // Healthy files should never get here, so leave a trace. The tests watch for it.
      console.warn(`qpdf could not read file ${item + 1}. Trying again with a clean copy.`);
      prepared[item] = cleanCopy(document);
      return join();
    }
  };

  let bytes = await join();
  let bookmarksLost = false;

  if (sources.some((source) => source.navigation)) {
    try {
      const joined = openSource(mupdf, { data: bytes });
      const place = joined.outlineIterator();
      let firstPage = 0;
      sources.forEach((source, index) => {
        onProgress("restoring", 70 + Math.round((20 * index) / sources.length));
        if (source.navigation) restoreNavigation(joined, source.document, firstPage, place);
        firstPage += source.pages;
      });
      bytes = saveDocument(joined, "garbage,compress");
      joined.destroy();
    } catch {
      // The joined pages are still good. Offer them, and say what is missing.
      bookmarksLost = true;
    }
  }

  onProgress("checking", 95);
  checkResult(mupdf, bytes, expected);
  onProgress("checking", 100);
  return { bytes, pages: expected, bookmarksLost };
}
