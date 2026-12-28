import { toJobError } from "./errors";
import { forgetMissingPages, readTags } from "./mupdf/forget-pages";
import type { Mupdf } from "./mupdf/load";
import type { QpdfWithOutput } from "./qpdf/load";
import { pagePicker } from "./qpdf/pick";
import { checkResult, cleanCopy, openSource, saveDocument, SMALL_AND_UNLOCKED, type PdfBytes, type PdfSource } from "./source";

/** qpdf does not give back all memory after a run, and fails after some hundred runs. So each batch gets a new one. */
const FILES_PER_BATCH = 50;

/**
 * Makes one new PDF for each group of page positions, in the order given.
 * Remove, extract, reorder and split all come down to this.
 */
export async function pickPages(
  mupdf: Mupdf,
  newQpdf: () => Promise<QpdfWithOutput>,
  input: PdfSource,
  groups: number[][],
  onFile: (bytes: PdfBytes, pages: number) => void,
  onPercent: (percent: number) => void,
) {
  const source = openSource(mupdf, input);
  const total = source.countPages();
  const tags = groups.some((pages) => pages.length < total) ? readTags(source) : undefined;

  // qpdf rejects damaged files that MuPDF can recover, so it gets a clean copy of those.
  let prepared = source.wasRepaired() ? cleanCopy(source) : input;

  /** qpdf reads the whole file for every new one, so a long split first takes out the pages of the batch. */
  const pickerFor = async (batch: number[][]) => {
    const direct = pagePicker(await newQpdf(), prepared);
    if (groups.length <= FILES_PER_BATCH) return direct;
    const needed = [...new Set(batch.flat())].sort((a, b) => a - b);
    const position = new Map(needed.map((page, index) => [page, index]));
    const fromBatch = pagePicker(await newQpdf(), { data: direct(needed) });
    return (pages: number[], onPercent?: (percent: number) => void) => fromBatch(pages.map((page) => position.get(page) ?? 0), onPercent);
  };

  const finish = (picked: PdfBytes, pages: number[]) => {
    const kept = new Set(pages);
    let bytes = picked;
    if (kept.size < total) {
      const result = openSource(mupdf, { data: bytes });
      forgetMissingPages(result, tags, kept);
      bytes = saveDocument(result, SMALL_AND_UNLOCKED);
      result.destroy();
    }
    checkResult(mupdf, bytes, pages.length);
    onFile(bytes, pages.length);
  };

  let done = 0;
  const work = async () => {
    while (done < groups.length) {
      const batch = groups.slice(done, done + FILES_PER_BATCH);
      const pick = await pickerFor(batch);
      for (const pages of batch) {
        const share = (percent: number) => onPercent(Math.round((100 * (done + percent / 100)) / groups.length));
        finish(pick(pages, (percent) => share(percent * 0.7)), pages);
        done++;
        onPercent(Math.round((100 * done) / groups.length));
      }
    }
  };

  try {
    await work();
  } catch (error) {
    if (toJobError(error).code !== "damaged" || prepared !== input) throw error;
    // Healthy files should never get here, so leave a trace. The tests watch for it.
    console.warn("qpdf could not read the file. Trying again with a clean copy.");
    prepared = cleanCopy(source);
    await work();
  }
}
