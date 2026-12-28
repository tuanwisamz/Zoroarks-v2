import type { PDFDocument } from "mupdf";
import { blobSource, bytesSource } from "./byte-source";
import { JobError, toJobError } from "./errors";
import type { Mupdf } from "./mupdf/load";
import { openPdf } from "./mupdf/open";
import { hasNavigation, restoreNavigation } from "./mupdf/restore-navigation";
import { joinPdfs, type JoinInput } from "./qpdf/join";
import type { QpdfWithOutput } from "./qpdf/load";

export type MergeStage = "joining" | "restoring" | "checking";

export interface MergeResult {
  bytes: Uint8Array<ArrayBuffer>;
  pages: number;
  /** True when the files are joined, but bookmarks could not be carried over. */
  bookmarksLost: boolean;
}

const sourceOf = (data: Blob | Uint8Array) => (data instanceof Blob ? blobSource(data) : bytesSource(data));

function open(mupdf: Mupdf, { data, password }: JoinInput, item?: number) {
  try {
    const result = openPdf(mupdf, sourceOf(data), password);
    if (result.locked) throw new JobError("wrong-password", item);
    return result.document;
  } catch (error) {
    const problem = toJobError(error, "damaged");
    throw new JobError(problem.code, item, problem.message);
  }
}

/** Writes a clean, unlocked copy of a file, using whatever MuPDF could recover from it. */
function rewrite(document: PDFDocument): JoinInput {
  const saved = document.saveToBuffer("garbage,encrypt=none");
  const data = saved.asUint8Array().slice();
  saved.destroy();
  return { data };
}

/** Joins PDFs in the given order, then opens the result and counts its pages. */
export async function mergePdfs(
  mupdf: Mupdf,
  /** qpdf can run only once, so a second attempt needs a new one. */
  newQpdf: () => Promise<QpdfWithOutput>,
  inputs: JoinInput[],
  onProgress: (stage: MergeStage, percent: number) => void,
): Promise<MergeResult> {
  const sources = inputs.map((input, index) => {
    const document = open(mupdf, input, index);
    return { document, pages: document.countPages(), navigation: hasNavigation(document) };
  });
  const expected = sources.reduce((total, source) => total + source.pages, 0);

  // qpdf rejects damaged files that MuPDF can recover, so it gets a clean copy of those.
  const prepared = inputs.map((input, index) => {
    const document = sources[index]?.document;
    return document?.wasRepaired() ? rewrite(document) : input;
  });
  const join = async (): Promise<Uint8Array<ArrayBuffer>> => {
    try {
      return joinPdfs(await newQpdf(), prepared, (percent) => onProgress("joining", Math.round(percent * 0.7)));
    } catch (error) {
      const { code, item } = toJobError(error);
      const document = item === undefined ? undefined : sources[item]?.document;
      // Each file gets one second chance: once rewritten, it is no longer the original input.
      if (code !== "damaged" || item === undefined || !document || prepared[item] !== inputs[item]) throw error;
      // Healthy files should never get here, so leave a trace. The tests watch for it.
      console.warn(`qpdf could not read file ${item + 1}. Trying again with a clean copy.`);
      prepared[item] = rewrite(document);
      return join();
    }
  };

  let bytes = await join();
  let bookmarksLost = false;

  if (sources.some((source) => source.navigation)) {
    try {
      const joined = open(mupdf, { data: bytes });
      const place = joined.outlineIterator();
      let firstPage = 0;
      sources.forEach((source, index) => {
        onProgress("restoring", 70 + Math.round((20 * index) / sources.length));
        if (source.navigation) restoreNavigation(joined, source.document, firstPage, place);
        firstPage += source.pages;
      });
      const saved = joined.saveToBuffer("garbage,compress");
      // Copy it out, because the engine's memory is about to go away.
      bytes = saved.asUint8Array().slice() as Uint8Array<ArrayBuffer>;
      saved.destroy();
      joined.destroy();
    } catch {
      // The joined pages are still good. Offer them, and say what is missing.
      bookmarksLost = true;
    }
  }

  onProgress("checking", 95);
  const result = open(mupdf, { data: bytes });
  const pages = result.countPages();
  if (pages !== expected || result.wasRepaired()) {
    throw new JobError("incomplete-result", undefined, `expected ${expected} pages, found ${pages}`);
  }
  onProgress("checking", 100);
  return { bytes, pages, bookmarksLost };
}
