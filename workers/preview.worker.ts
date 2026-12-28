import type { PDFDocument } from "mupdf";
import { drawPage } from "@/engines/mupdf/draw-page";
import { loadMupdf, type Mupdf } from "@/engines/mupdf/load";
import { openSource } from "@/engines/source";
import type { PreviewAnswer, PreviewRequest } from "@/lib/pages/preview-protocol";

/** Keeps one PDF open and draws its pages on request. The tool closes this worker when it is done with it. */
let opened: Promise<{ mupdf: Mupdf; document: PDFDocument }> | undefined;
let drawn = 0;
/** Fonts and pictures of pages drawn earlier pile up in the engine, so they are dropped now and then. */
const PAGES_BEFORE_CLEANING = 30;

const answer = (message: PreviewAnswer, transfer: Transferable[] = []) => self.postMessage(message, { transfer });

self.onmessage = async ({ data }: MessageEvent<PreviewRequest>) => {
  if (data.type === "open") {
    opened = loadMupdf(data.mupdf).then((mupdf) => ({ mupdf, document: openSource(mupdf, { data: data.file, password: data.password }) }));
    // Every drawing request reports the failure, so it needs no report of its own.
    opened.catch(() => {});
    return;
  }
  try {
    if (!opened) throw new Error("No PDF is open");
    const { mupdf, document } = await opened;
    const picture = await createImageBitmap(drawPage(mupdf, document, data.page, data.width, data.height));
    if (++drawn % PAGES_BEFORE_CLEANING === 0) mupdf.emptyStore();
    answer({ id: data.id, picture }, [picture]);
  } catch {
    answer({ id: data.id });
  }
};
