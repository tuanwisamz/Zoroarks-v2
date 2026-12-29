import type { PDFDocument } from "mupdf";
import { JobError } from "../errors";
import { extraFilesFor, familyInPdf, fontRules, isEmptyBox, keyOf, standInsFor, type StandIn } from "../libreoffice/fonts";
import type { FontFile, LibreOffice } from "../libreoffice/load";
import type { Mupdf } from "../mupdf/load";
import { openSource } from "../source";
import { prepareSheets } from "./fit-sheets";
import type { OfficeFacts } from "./open";

/** Fit all columns on the page, print it the way Excel does, or put each sheet on one page. */
export type SheetMode = "fit" | "excel" | "one-page";

export interface OfficeChoices {
  sheets: SheetMode;
  /** The language of the browser, such as "en-GB". */
  language: string;
}

/** A font from the user's computer. */
export interface LentFont extends FontFile {
  family: string;
}

export interface OfficeResult {
  bytes: Uint8Array<ArrayBuffer>;
  pages: number;
  /** Fonts that were replaced by one that looks a little different. */
  replaced: Pick<StandIn, "wanted" | "used">[];
  /** Pages with letters that no font has, so they became empty boxes. */
  emptyBoxes: number[];
  hiddenSlides: number;
}

export type OfficeStage = "loading" | "working" | "writing" | "checking";

interface Engines {
  libreOffice: (fonts: FontFile[], rules: string, onPercent: (percent: number) => void) => Promise<LibreOffice>;
  mupdf: Mupdf;
  /** Reads one of the extra fonts of the app. */
  readFont: (file: string) => Promise<Uint8Array>;
}

const setting = (value: boolean) => ({ type: "boolean", value: String(value) });

/** Turns an unlocked Office file into a PDF, and opens that PDF to be sure it is complete. */
export async function officeToPdf(
  { libreOffice, mupdf, readFont }: Engines,
  source: Uint8Array<ArrayBuffer>,
  facts: OfficeFacts,
  { sheets, language }: OfficeChoices,
  lent: LentFont[],
  report: (stage: OfficeStage, percent?: number) => void,
): Promise<OfficeResult> {
  const standIns = standInsFor(facts.fonts, lent.map(({ family }) => family));
  const names = [...Object.keys(facts.fonts), ...standIns.map(({ used }) => used)];
  const extra = await Promise.all(extraFilesFor(names).map(async (name) => ({ name, bytes: await readFont(name) })));
  const office = await libreOffice([...extra, ...lent], fontRules(standIns), (percent) => report("loading", percent));

  report("working");
  let { ending } = facts;
  let bytes = source;
  const open = (name: string) =>
    office.open(name).catch((error: unknown) => {
      throw facts.maybeLocked ? new JobError("locked-old-office") : error;
    });
  const isBook = ending.startsWith("xl");
  if (isBook && sheets === "fit" && (ending === "xls" || ending === "xlsb")) {
    // Only the newer format can be prepared, so change it first.
    office.write(`book.${ending}`, bytes);
    const old = await open(`book.${ending}`);
    await old.save("book.new.xlsx", "xlsx");
    old.close();
    bytes = office.read("book.new.xlsx");
    ending = "xlsx";
  }
  if (ending === "xlsx" || ending === "xlsm") bytes = await prepareSheets(bytes, { fit: sheets === "fit", language });
  office.write(`file.${ending}`, bytes);
  const document = await open(`file.${ending}`);

  report("writing");
  await document.save("file.pdf", "pdf", isBook && sheets === "one-page" ? JSON.stringify({ SinglePageSheets: setting(true) }) : "");
  const made = office.read("file.pdf");

  report("checking");
  const pdf = openSource(mupdf, { data: made });
  const pages = pdf.countPages();
  if (pdf.wasRepaired() || pages < 1 || (facts.slides !== undefined && pages !== facts.slides)) {
    throw new JobError("incomplete-result", undefined, `${pages} pages, expected ${facts.slides ?? "some"}`);
  }
  const found = fontsIn(pdf);
  return {
    bytes: made,
    pages,
    replaced: standIns.filter(({ used, twin }) => !twin && found.has(familyOf(used))).map(({ wanted, used }) => ({ wanted, used })),
    emptyBoxes: emptyBoxesIn(mupdf, pdf),
    hiddenSlides: facts.hiddenSlides ?? 0,
  };
}

/** Finds the pages where letters became empty boxes. The PDF still knows which letters they should have been. */
function emptyBoxesIn(mupdf: Mupdf, pdf: PDFDocument): number[] {
  const pages: number[] = [];
  let found = false;
  const device = new mupdf.Device({
    fillText: (text) =>
      void (found || text.walk({ showGlyph: (font, _place, _glyph, letter) => void (found ||= isEmptyBox(letter, () => font.getName())) })),
  });
  for (let index = 0; index < pdf.countPages(); index++) {
    found = false;
    const page = pdf.loadPage(index);
    page.run(device, mupdf.Matrix.identity);
    page.destroy();
    if (found) pages.push(index + 1);
  }
  device.close();
  return pages;
}

/** "Montserrat Black" is written as "Montserrat-Black" in a PDF, so compare the family only. */
const familyOf = (used: string) => keyOf(used.replace(/ (Light|Medium|SemiBold|ExtraBold|Black)$/, ""));

function fontsIn(pdf: PDFDocument): Set<string> {
  const names = new Set<string>();
  for (let number = 1; number < pdf.countObjects(); number++) {
    const object = pdf.newIndirect(number).resolve();
    if (object.isDictionary() && object.get("BaseFont").isName()) names.add(familyInPdf(object.get("BaseFont").asName()));
  }
  return names;
}
