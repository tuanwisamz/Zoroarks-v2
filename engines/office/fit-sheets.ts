import JSZip from "jszip";
import { JobError } from "../errors";

/** Papers by the number Excel gives them, in points, upright. */
const papers: Record<string, [width: number, height: number]> = {
  "1": [612, 792],
  "5": [612, 1008],
  "8": [842, 1191],
  "9": [595, 842],
  "11": [420, 595],
};
const A4 = "9";
const LETTER = "1";
const POINTS_PER_INCH = 72;
/** Excel's own values, for sheets that do not say anything else. */
const USUAL_MARGIN = 0.7;
const USUAL_COLUMN = 8.43;
/** Letters are never exactly as wide as in Excel, so a sheet that only just fits may not. */
const SAFE = 0.97;

/** A sheet counts its columns in digits of its main font. This is close enough for all common ones. */
const columnPoints = (digits: number) => (digits > 0 ? Math.trunc(digits * 7 + 5) * 0.75 : 0);

/** "AB" becomes 28. */
const columnNumber = (letters: string) => [...letters].reduce((total, letter) => 26 * total + letter.charCodeAt(0) - 64, 0);

const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const isOn = (value: string | undefined) => value === "1" || value === "true";
const without = (tag: string, ...names: string[]) => names.reduce((text, name) => text.replace(new RegExp(`\\s${name}="[^"]*"`), ""), tag);

interface Around {
  /** The last column that a picture or chart reaches. */
  drawnTo?: number;
  /** Columns the user chose for printing, such as [1, 6]. */
  printed?: [first: number, last: number];
  /** The paper to use when the sheet names none. */
  paper: string;
}

/** The width of everything that would be printed, in points. */
export function sheetWidth(xml: string, { drawnTo = 0, printed }: Around): number {
  const format = /<sheetFormatPr\s[^>]*>/.exec(xml)?.[0] ?? "";
  const usual = Number(attribute(format, "defaultColWidth") ?? USUAL_COLUMN + 0.71);
  let last = drawnTo;
  // Later rows often go less far, so compare the short letters first.
  const seen = new Set<string>();
  for (const [, letters] of xml.matchAll(/<c r="([A-Z]+)\d+"/g)) seen.add(letters!);
  for (const letters of seen) last = Math.max(last, columnNumber(letters));
  const [from, to] = printed ?? [1, last];
  const widths = new Map<number, number>();
  for (const [tag] of xml.matchAll(/<col\s[^>]*>/g)) {
    const width = isOn(attribute(tag, "hidden")) ? 0 : Number(attribute(tag, "width") ?? usual);
    const end = Math.min(to, Number(attribute(tag, "max")));
    for (let column = Number(attribute(tag, "min")); column <= end; column++) widths.set(column, width);
  }
  let total = 0;
  for (let column = from; column <= to; column++) total += columnPoints(widths.get(column) ?? usual);
  return total;
}

/** Puts a tag in its place: Excel's file format has a fixed order. */
function insertAfter(xml: string, before: string[], tag: string): string {
  let at = -1;
  for (const name of before) {
    const pattern = new RegExp(`<${name}(\\s[^>]*)?/>|</${name}>`, "g");
    for (const match of xml.matchAll(pattern)) at = Math.max(at, match.index + match[0].length);
  }
  return at < 0 ? xml : xml.slice(0, at) + tag + xml.slice(at);
}

const beforePageSetup = ["sheetData", "sheetCalcPr", "sheetProtection", "protectedRanges", "scenarios", "autoFilter", "sortState", "dataConsolidate", "customSheetViews", "mergeCells", "phoneticPr", "conditionalFormatting", "dataValidations", "hyperlinks", "printOptions", "pageMargins"];

/** Makes all columns of one sheet fit on the page, turned sideways when that helps. A sheet that already fits stays as it is. */
export function fitSheet(xml: string, around: Around): string {
  const setup = /<pageSetup(\s[^>]*)?\/>/.exec(xml)?.[0];
  const known = setup ?? "<pageSetup/>";
  const paper = attribute(known, "paperSize") ?? around.paper;
  const margins = /<pageMargins\s[^>]*>/.exec(xml)?.[0] ?? "";
  const side = (name: string) => Number(attribute(margins, name) ?? USUAL_MARGIN) * POINTS_PER_INCH;
  const [short, long] = papers[paper] ?? papers[A4]!;
  const sideways = attribute(known, "orientation") === "landscape";
  const room = (sideways ? long : short) - side("left") - side("right");
  const width = sheetWidth(xml, around);
  const alreadyFits = isOn(attribute(/<pageSetUpPr\s[^>]*>/.exec(xml)?.[0] ?? "", "fitToPage"));
  const scale = Number(attribute(known, "scale") ?? 100) / 100;

  let next = known.replace(/\/>$/, "");
  if (!attribute(known, "paperSize")) next += ` paperSize="${paper}"`;
  // The author of the sheet already chose how it fits.
  const change = !alreadyFits && width * scale > room * SAFE;
  if (change) {
    next = without(next, "scale", "fitToWidth", "fitToHeight");
    if (!sideways && width > room) next = `${without(next, "orientation")} orientation="landscape"`;
    next += ' fitToWidth="1" fitToHeight="0"';
  }
  next += "/>";
  let changed = setup ? xml.replace(setup, () => next) : insertAfter(xml, beforePageSetup, next);
  if (change) changed = withFitSwitch(changed);
  return changed;
}

/** The size of the page only counts when this switch is on. */
function withFitSwitch(xml: string): string {
  const on = '<pageSetUpPr fitToPage="1"/>';
  const known = /<pageSetUpPr\s[^>]*>/.exec(xml)?.[0];
  if (known) return xml.replace(known, () => `${without(known.replace(/\s*\/>$/, ""), "fitToPage")} fitToPage="1"/>`);
  const alone = /<sheetPr(\s[^>]*)?\/>/.exec(xml);
  if (alone) return xml.replace(alone[0], () => `<sheetPr${alone[1] ?? ""}>${on}</sheetPr>`);
  if (xml.includes("</sheetPr>")) return xml.replace("</sheetPr>", () => `${on}</sheetPr>`);
  return xml.replace(/<worksheet(\s[^>]*)?>/, (tag) => `${tag}<sheetPr>${on}</sheetPr>`);
}

/** Some programs leave out the name of a font. LibreOffice then takes a very different one, so fill in the main font. */
export function nameFonts(styles: string): string {
  const main = /<name val="[^"]*"\/>/.exec(styles)?.[0];
  if (!main) return styles;
  return styles.replace(/<font>(.*?)<\/font>/gs, (font, body: string) => (body.includes("<name ") ? font : `<font>${body}${main}</font>`));
}

const SHORT_DATE = "14";
const DATE_AND_TIME = "22";
/** Far above the numbers that Excel gives to formats of its own. */
const FREE_NUMBER = 9000;

/** How a region writes a short date, in the words of Excel: "dd/mm/yyyy". */
export function shortDate(language: string): string {
  const words: Partial<Record<Intl.DateTimeFormatPartTypes, (value: string) => string>> = {
    day: (value) => "d".repeat(value.length),
    month: (value) => "m".repeat(value.length),
    year: () => "yyyy",
    literal: (value) => value.replace(/[^ ./-]/g, ""),
  };
  // A day and a month below 10 show whether the region writes a zero in front.
  const parts = new Intl.DateTimeFormat(`${language}-u-ca-gregory-nu-latn`, { day: "numeric", month: "numeric", year: "numeric" }).formatToParts(new Date(2026, 1, 3));
  return parts.map(({ type, value }) => words[type]?.(value) ?? "").join("");
}

/** Excel leaves two date formats to the region of the computer. LibreOffice always writes them the American way, so spell them out. */
export function localDates(styles: string, language: string): string {
  const date = shortDate(language);
  const formats = `<numFmt numFmtId="${FREE_NUMBER}" formatCode="${date}"/><numFmt numFmtId="${FREE_NUMBER + 1}" formatCode="${date} hh:mm"/>`;
  const changed = styles.replace(/<xf\s[^>]*>/g, (tag) =>
    tag.replace(/numFmtId="(\d+)"/, (same, id: string) => (id === SHORT_DATE ? `numFmtId="${FREE_NUMBER}"` : id === DATE_AND_TIME ? `numFmtId="${FREE_NUMBER + 1}"` : same)),
  );
  if (changed === styles) return styles;
  const list = /<numFmts(\s[^>/]*)?>/;
  if (list.test(changed)) return changed.replace(list, () => `<numFmts>${formats}`);
  return changed.replace(/<numFmts[^>]*\/>/, "").replace(/<styleSheet[^>]*>/, (tag) => `${tag}<numFmts>${formats}</numFmts>`);
}

/** Where this region prints on Letter paper, that is what a sheet without a paper size gets. */
export const usesLetter = (language: string) => /-(US|CA|MX|PH|CO|CL|VE|CR|GT|PA|PR|DO|SV|NI)\b/i.test(language);

export interface SheetChoices {
  /** Fits all columns on the page. */
  fit: boolean;
  /** The language of the browser, such as "en-GB". It decides how dates look, and the paper of sheets that name none. */
  language: string;
}

/** Prepares a copy of a workbook for printing. The user's file is not touched. */
export async function prepareSheets(bytes: Uint8Array, { fit, language }: SheetChoices): Promise<Uint8Array<ArrayBuffer>> {
  try {
    const zip = await JSZip.loadAsync(bytes);
    const read = async (name: string) => (await zip.file(name)?.async("string")) ?? "";
    const paper = usesLetter(language) ? LETTER : A4;
    const styles = await read("xl/styles.xml");
    if (styles) zip.file("xl/styles.xml", localDates(nameFonts(styles), language));

    const book = await read("xl/workbook.xml");
    const links = targets(await read("xl/_rels/workbook.xml.rels"), "xl/");
    const sheets = [...book.matchAll(/<sheet\s[^>]*>/g)].map(([tag]) => links.get(attribute(tag, "r:id") ?? "") ?? "");
    const printed = new Map<number, [number, number]>();
    for (const [, tag, area] of book.matchAll(/<definedName(\s[^>]*)>([^<]*)<\/definedName>/g)) {
      if (attribute(tag!, "name") !== "_xlnm.Print_Area") continue;
      const columns = [...area!.matchAll(/\$([A-Z]+)(?=\$|:|,|$)/g)].map(([, letters]) => columnNumber(letters!));
      if (columns.length > 0) printed.set(Number(attribute(tag!, "localSheetId")), [Math.min(...columns), Math.max(...columns)]);
    }

    for (const [index, name] of sheets.entries()) {
      // A chart on a sheet of its own always fills one page.
      if (!name.includes("/worksheets/") || !zip.file(name)) continue;
      const xml = await read(name);
      if (!fit) {
        zip.file(name, withPaper(xml, paper));
        continue;
      }
      const own = targets(await read(name.replace(/([^/]+)$/, "_rels/$1.rels")), "xl/worksheets/");
      let drawnTo = 0;
      for (const drawing of own.values()) {
        if (!drawing.includes("/drawings/drawing")) continue;
        for (const [, column] of (await read(drawing)).matchAll(/<xdr:to>\s*<xdr:col>(\d+)</g)) drawnTo = Math.max(drawnTo, Number(column) + 1);
      }
      zip.file(name, fitSheet(xml, { drawnTo, printed: printed.get(index), paper }));
    }
    return (await zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 1 } })) as Uint8Array<ArrayBuffer>;
  } catch (error) {
    throw new JobError("damaged-office", undefined, String(error));
  }
}

function withPaper(xml: string, paper: string): string {
  const setup = /<pageSetup(\s[^>]*)?\/>/.exec(xml)?.[0];
  if (!setup) return insertAfter(xml, beforePageSetup, `<pageSetup paperSize="${paper}"/>`);
  return attribute(setup, "paperSize") ? xml : xml.replace(setup, () => `<pageSetup paperSize="${paper}"${setup.slice("<pageSetup".length)}`);
}

/** Which file each link of a part points to, as a full path inside the ZIP. */
function targets(xml: string, folder: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const [tag] of xml.matchAll(/<Relationship\s[^>]*>/g)) {
    const [id, target] = [attribute(tag, "Id"), attribute(tag, "Target")];
    if (id && target && attribute(tag, "TargetMode") !== "External") found.set(id, new URL(target, `file:///${folder}`).pathname.slice(1));
  }
  return found;
}
