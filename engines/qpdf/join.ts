import type { PdfBytes, PdfSource } from "../source";
import type { QpdfWithOutput } from "./load";
import { addInputs, passwordSetting, runQpdf } from "./run";

/**
 * Joins PDFs in order. qpdf keeps links, comments and form fields, and renames
 * form fields that would clash. It drops bookmarks: see mupdf/restore-navigation.ts.
 */
export function joinPdfs(engine: QpdfWithOutput, inputs: PdfSource[], onPercent: (percent: number) => void): PdfBytes {
  const paths = addInputs(engine, inputs);
  const pages = inputs.flatMap((input, index) => [paths[index] ?? "", ...passwordSetting(input), "1-z"]);
  return runQpdf(engine, ["--empty", "--pages", ...pages, "--"], onPercent);
}
