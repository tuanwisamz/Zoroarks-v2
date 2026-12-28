import { editPages, type PageEdit } from "./mupdf/edit-pages";
import type { Mupdf } from "./mupdf/load";
import { checkResult, openSource, saveDocument, SMALL_AND_UNLOCKED, type PdfBytes, type PdfSource } from "./source";

/** Makes a changed copy of a PDF: turned, cropped or numbered. */
export function editPdf(mupdf: Mupdf, input: PdfSource, edit: PageEdit, onPercent: (percent: number) => void): { bytes: PdfBytes; pages: number } {
  const document = openSource(mupdf, input);
  const pages = document.countPages();
  editPages(document, edit, (percent) => onPercent(Math.round(percent * 0.6)));
  const bytes = saveDocument(document, SMALL_AND_UNLOCKED);
  document.destroy();
  onPercent(90);
  checkResult(mupdf, bytes, pages);
  onPercent(100);
  return { bytes, pages };
}
