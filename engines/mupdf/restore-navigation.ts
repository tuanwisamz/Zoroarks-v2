import type { OutlineIterator, PDFDocument } from "mupdf";

type OutlineItems = NonNullable<ReturnType<PDFDocument["loadOutline"]>>;

const NAMED_TARGET = "#nameddest=";
const isInternal = (address: string) => address.startsWith("#");

/** True when joining this file loses something that restoreNavigation can bring back. */
export function hasNavigation(source: PDFDocument): boolean {
  if (source.loadOutline()?.length) return true;
  const names = source.getTrailer().get("Root", "Names", "Dests");
  const oldNames = source.getTrailer().get("Root", "Dests");
  return !names.isNull() || !oldNames.isNull();
}

/** Translates an address inside one source file into the same place in the joined file. */
function moveAddress(joined: PDFDocument, source: PDFDocument, firstPage: number, address: string): string | undefined {
  const target = source.resolveLinkDestination(address);
  if (!(target.page >= 0)) return undefined;
  return joined.formatLinkURI({ ...target, page: target.page + firstPage });
}

function addBookmarks(joined: PDFDocument, source: PDFDocument, firstPage: number, place: OutlineIterator, items: OutlineItems) {
  for (const { title, uri, open, down } of items) {
    const moved = uri && isInternal(uri) ? moveAddress(joined, source, firstPage, uri) : uri;
    place.insert({ title, uri: moved, open });
    if (down?.length) {
      place.prev();
      place.down();
      addBookmarks(joined, source, firstPage, place, down);
      place.up();
      place.next();
    }
  }
}

/**
 * Brings back what joining loses: each file's bookmarks, and links that point
 * to a name instead of a page. Call it once per source file, in order.
 */
export function restoreNavigation(joined: PDFDocument, source: PDFDocument, firstPage: number, place: OutlineIterator) {
  addBookmarks(joined, source, firstPage, place, source.loadOutline() ?? []);
  const pages = source.countPages();
  for (let index = 0; index < pages; index++) {
    const page = joined.loadPage(firstPage + index);
    for (const link of page.getLinks()) {
      const address = link.getURI();
      if (!address.startsWith(NAMED_TARGET)) continue;
      const moved = moveAddress(joined, source, firstPage, address);
      if (moved) link.setURI(moved);
    }
    page.destroy();
  }
}
