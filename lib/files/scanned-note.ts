import type { Note } from "@/lib/jobs/use-tool-run";
import { pageList } from "./format";

/** For scans that a scanner program already read. Its words are used, because the page itself is only a picture. */
export const scannedNote = (pages: number[]): Note => ({
  kind: "warning",
  title: `${pageList(pages)} ${pages.length === 1 ? "is a scan" : "are scans"}.`,
  text: "The words come from the scanner program, so check them for reading mistakes. Pictures on scanned pages are left out.",
});
