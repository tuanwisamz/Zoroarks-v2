import type { PdfBytes, PdfSource } from "../source";
import type { QpdfWithOutput } from "./load";
import { addInputs, passwordSetting, runQpdf } from "./run";

/** Writes page positions the way qpdf reads them: 0, 1, 2, 6 becomes "1-3,7". Backwards works too. */
export function pageList(pages: number[]): string {
  const parts: string[] = [];
  for (let start = 0; start < pages.length; ) {
    const first = pages[start] ?? 0;
    const step = pages[start + 1] === first - 1 ? -1 : 1;
    let end = start;
    while (pages[end + 1] === (pages[end] ?? 0) + step) end++;
    parts.push(end === start ? `${first + 1}` : `${first + 1}-${(pages[end] ?? 0) + 1}`);
    start = end + 1;
  }
  return parts.join(",");
}

/**
 * Makes new PDFs from chosen pages of one file. qpdf really leaves the other
 * pages out, and keeps form fields. MuPDF does only one of the two.
 */
export function pagePicker(engine: QpdfWithOutput, input: PdfSource) {
  const [path = ""] = addInputs(engine, [input]);
  return (pages: number[], onPercent?: (percent: number) => void): PdfBytes =>
    runQpdf(engine, ["--decrypt", ...passwordSetting(input), path, "--pages", ".", pageList(pages), "--"], onPercent);
}
