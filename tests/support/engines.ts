import { createRequire } from "node:module";
import path from "node:path";
import * as mupdf from "mupdf";
import type { PDFDocument } from "mupdf";
import { startQpdf, type CreateQpdf } from "@/engines/qpdf/load";

export { mupdf };

const qpdfFile = createRequire(import.meta.url).resolve("@neslinesli93/qpdf-wasm");

/** qpdf runs once and stops, so every test needs a new one, just like in the app. */
export async function newQpdf() {
  const { default: create } = (await import("@neslinesli93/qpdf-wasm")) as unknown as { default: CreateQpdf };
  return startQpdf(create, (file) => path.join(path.dirname(qpdfFile), file));
}

function openForTest(bytes: Uint8Array): PDFDocument {
  const document = mupdf.Document.openDocument(bytes, "application/pdf").asPDF();
  if (!document) throw new Error("Not a PDF");
  return document;
}

/** Opens a finished file on its own terms and lists what a reader would find. */
export function describePdf(bytes: Uint8Array) {
  const document = openForTest(bytes);
  type Items = NonNullable<ReturnType<typeof document.loadOutline>>;
  const bookmarks = (items: Items | null | undefined): unknown[] =>
    (items ?? []).map((item) => [item.title, (item.page ?? -1) + 1, ...(item.down?.length ? [bookmarks(item.down)] : [])]);
  return {
    repaired: document.wasRepaired(),
    locked: document.needsPassword(),
    bookmarks: bookmarks(document.loadOutline()),
    pages: Array.from({ length: document.countPages() }, (_, index) => {
      const page = document.loadPage(index);
      return {
        text: page.toStructuredText("").asText().trim(),
        bounds: page.getBounds(),
        links: page.getLinks().map((link) => (link.isExternal() ? link.getURI() : document.resolveLink(link.getURI()) + 1)),
        comments: page.getAnnotations().map((annotation) => annotation.getType()),
        fields: page.getWidgets().map((field) => [field.getName(), field.getValue()]),
      };
    }),
  };
}

export function lockPdf(bytes: Uint8Array, password: string): Uint8Array<ArrayBuffer> {
  const document = openForTest(bytes);
  const saved = document.saveToBuffer(`encrypt=aes-256,user-password=${password},owner-password=owner-${password}`);
  return saved.asUint8Array().slice() as Uint8Array<ArrayBuffer>;
}

