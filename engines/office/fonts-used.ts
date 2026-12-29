import type JSZip from "jszip";
import { JobError } from "../errors";
import type { CompoundFile } from "./compound";

/** What kind of letters a font has. It helps to choose a stand-in for a font nobody knows. */
export type FontLook = "serif" | "sans" | "mono";
export type FontsUsed = Record<string, FontLook | "unknown">;

/** Scripts that the free fonts in this app have no letters for. */
export type Script = "chinese" | "japanese" | "korean" | "thai" | "indic" | "southeast-asian";

const letters: Record<Script, RegExp> = {
  japanese: /[\u3040-\u30ff]/,
  korean: /[\u1100-\u11ff\uac00-\ud7af]/,
  chinese: /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/,
  thai: /[\u0e00-\u0e7f]/,
  indic: /[\u0900-\u0dff]/,
  "southeast-asian": /[\u1000-\u109f\u1780-\u17ff]/,
};

export const scriptsIn = (text: string) => (Object.keys(letters) as Script[]).filter((script) => letters[script].test(text));

const looks: Record<string, FontLook> = { roman: "serif", swiss: "sans", modern: "mono" };
const looksByNumber: (FontLook | undefined)[] = [undefined, "serif", "sans", "mono"];

/**
 * Reads the look from the ten numbers that describe a font (PANOSE). Word also writes a plain
 * "family", but that one can be wrong: it calls Verdana a serif font.
 */
function lookOf(numbers: ArrayLike<number>): FontLook | undefined {
  const [kind, serifs, , width] = [numbers[0], numbers[1]!, numbers[2], numbers[3]];
  if (kind !== 2 || serifs < 2) return undefined;
  if (width === 9) return "mono";
  return serifs >= 11 ? "sans" : "serif";
}

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (text: string) => text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => entities[name]!);

/** Collects names. A name that starts with "+" means "the font of the theme", and "@" marks vertical text. */
function collector() {
  const fonts: FontsUsed = {};
  return {
    fonts,
    add(name: string | undefined, look?: FontLook) {
      const clean = plain(name ?? "").replace(/^@/, "").trim();
      if (!clean || clean.startsWith("+")) return;
      if (look || !(clean in fonts)) fonts[clean] = look ?? "unknown";
    },
  };
}

/** The parts that hold words, for each kind of file. */
const wordParts = /^(word\/(document|header|footer|footnotes|endnotes|comments)\d*\.xml|ppt\/slides\/slide\d+\.xml|(ppt|word|xl)\/(charts|diagrams)\/(chart|data)\d*\.xml|xl\/(sharedStrings|worksheets\/[^/]+)\.xml)$/;
const fontParts = /^(word\/[^/]+\.xml|ppt\/(slides|slideLayouts|slideMasters)\/[^/]+\.xml|xl\/(styles|sharedStrings)\.xml|(word|ppt|xl)\/(theme|drawings|charts|diagrams)\/[^/]+\.xml)$/;

/** True when the first tag is also closed at the end. */
function isWhole(xml: string): boolean {
  const root = /<([A-Za-z][\w:.-]*)/.exec(xml.slice(0, 4096))?.[1];
  if (root === undefined) return false;
  return xml.slice(-256).trimEnd().endsWith(`</${root}>`) || /^\s*(<\?[^>]*>\s*)?<[^>]*\/>\s*$/.test(xml);
}

/** Reads the names of the fonts, and looks for scripts, in a DOCX, PPTX or XLSX. */
export async function readModern(zip: JSZip): Promise<{ fonts: FontsUsed; scripts: Script[] }> {
  const { fonts, add } = collector();
  const scripts = new Set<Script>();
  for (const name of Object.keys(zip.files)) {
    const forWords = wordParts.test(name);
    const forFonts = fontParts.test(name);
    if (!forWords && !forFonts) continue;
    const xml = await zip.files[name]!.async("string");
    if (!isWhole(xml)) throw new JobError("damaged-office", undefined, `${name} is cut off`);
    if (forWords) for (const script of scriptsIn(xml)) scripts.add(script);
    if (!forFonts) continue;
    if (name === "word/fontTable.xml") {
      // Lists more fonts than the document uses, so it only tells what they look like.
      for (const [, font, rest] of xml.matchAll(/<w:font w:name="([^"]*)">(.*?)<\/w:font>/gs)) {
        const numbers = /<w:panose1 w:val="([\dA-Fa-f]{20})"/.exec(rest!)?.[1]?.match(/../g)?.map((pair) => parseInt(pair, 16));
        const look = (numbers && lookOf(numbers)) ?? looks[/<w:family w:val="(\w+)"/.exec(rest!)?.[1] ?? ""];
        if (look) add(font, look);
      }
    }
    for (const [tag] of xml.matchAll(/<w:rFonts [^>]*>/g)) for (const [, font] of tag.matchAll(/w:(?:ascii|hAnsi|eastAsia|cs)="([^"]*)"/g)) add(font);
    for (const [tag] of xml.matchAll(/<a:(?:latin|ea|cs) [^>]*>/g)) {
      const look = looksByNumber[Number(/pitchFamily="(\d+)"/.exec(tag)?.[1] ?? 0) >> 4];
      add(/typeface="([^"]*)"/.exec(tag)?.[1], look);
    }
    if (name.startsWith("xl/")) {
      for (const [, body] of xml.matchAll(/<(?:font|rPr)>(.*?)<\/(?:font|rPr)>/gs)) {
        const look = looksByNumber[Number(/<family val="(\d+)"/.exec(body!)?.[1] ?? 0)];
        add(/<(?:name|rFont) val="([^"]*)"/.exec(body!)?.[1], look);
      }
    }
  }
  return { fonts, scripts: [...scripts] };
}

const LEAST_RUN = 4;
const SAMPLE = 4 * 1024 * 1024;

/**
 * Looks for scripts in the main part of a DOC, where text is mixed with other data.
 * A wrong guess does little harm: it only lends a font that is not needed.
 */
function scriptsInWord(bytes: Uint8Array): Script[] {
  const even = bytes.subarray(0, Math.min(SAMPLE, bytes.length - (bytes.length % 2)));
  const found = new Set<Script>();
  let run = "";
  const end = () => {
    if (run.length >= LEAST_RUN) for (const script of scriptsIn(run)) found.add(script);
    run = "";
  };
  for (let at = 0; at < even.length; at += 2) {
    const [low, high] = [even[at]!, even[at + 1]!];
    const letter = String.fromCharCode(low | (high << 8));
    // Two plain letters side by side look like one Chinese letter.
    const plainPair = low >= 0x20 && low < 0x7f && high >= 0x20 && high < 0x7f;
    if (!plainPair && high > 0x08 && scriptsIn(letter).length > 0) run += letter;
    else end();
  }
  end();
  return [...found];
}

const utf16 = new TextDecoder("utf-16le");
const untilZero = (text: string) => text.split("\0", 1)[0]!;

/** Reads the names of the fonts in a DOC, PPT or XLS. A table that looks wrong is skipped, because the names are only a help. */
export function readOld(file: CompoundFile): { fonts: FontsUsed; scripts: Script[] } {
  const { fonts, add } = collector();
  let scripts: Script[] = [];
  try {
    if (file.has("WordDocument")) {
      const start = file.read("WordDocument");
      scripts = scriptsInWord(start);
      const info = new DataView(start.buffer);
      const table = file.read(info.getUint16(10, true) & 0x200 ? "1Table" : "0Table");
      const [from, size] = [info.getUint32(0x112, true), info.getUint32(0x116, true)];
      for (let at = from + 4; at + 40 < Math.min(from + size, table.length); at += table[at]! + 1) {
        const look = lookOf(table.subarray(at + 6, at + 16)) ?? looksByNumber[(table[at + 1]! >> 4) & 7];
        add(untilZero(utf16.decode(table.subarray(at + 40, at + table[at]! + 1))), look);
      }
    } else if (file.has("PowerPoint Document")) {
      const slides = file.read("PowerPoint Document");
      const view = new DataView(slides.buffer);
      let words = "";
      for (let at = 0; at + 8 <= slides.length; at++) {
        // The start of a text record: type 4000.
        if (slides[at + 2] === 0xa0 && slides[at + 3] === 0x0f && slides[at] === 0 && slides[at + 1] === 0) {
          words += utf16.decode(slides.subarray(at + 8, at + 8 + view.getUint32(at + 4, true)));
        }
        if (at + 76 > slides.length) continue;
        // The start of a font record: type 4023, 68 bytes long.
        if (slides[at + 2] !== 0xb7 || slides[at + 3] !== 0x0f || slides[at + 4] !== 68 || slides[at + 5] !== 0 || slides[at + 6] !== 0 || slides[at + 7] !== 0) continue;
        add(untilZero(utf16.decode(slides.subarray(at + 8, at + 72))), looksByNumber[slides[at + 75]! >> 4]);
      }
      scripts = scriptsIn(words);
    } else {
      for (const { type, body } of excelRecords(file)) {
        if (type !== FONT_RECORD || body.length < 17) continue;
        const wide = file.has("Workbook") && (body[15]! & 1) === 1;
        const text = body.subarray(file.has("Workbook") ? 16 : 15);
        add(wide ? utf16.decode(text.subarray(0, 2 * body[14]!)) : new TextDecoder("latin1").decode(text.subarray(0, body[14]!)), looksByNumber[body[11]!]);
      }
      if (file.has("Workbook")) scripts = scriptsIn(wideTexts(file));
    }
  } catch {
    // The conversion itself decides whether the file is damaged.
  }
  return { fonts, scripts };
}

const FONT_RECORD = 0x31;
const TEXTS_RECORD = 0xfc;
const MORE_RECORD = 0x3c;
const END_RECORD = 0x0a;

/** An XLS file is a row of records. The first group, up to its end mark, holds what the whole workbook shares. */
export function* excelRecords(file: CompoundFile): Generator<{ type: number; body: Uint8Array }> {
  const book = file.read(file.has("Workbook") ? "Workbook" : "Book");
  const view = new DataView(book.buffer);
  for (let at = 0; at + 4 <= book.length; ) {
    const type = view.getUint16(at, true);
    const size = view.getUint16(at + 2, true);
    if (type === END_RECORD) return;
    yield { type, body: book.subarray(at + 4, at + 4 + size) };
    at += 4 + size;
  }
}

/** The texts of the cells in an XLS, without the ones that hold only Western letters. */
function wideTexts(file: CompoundFile): string {
  const parts: Uint8Array[] = [];
  for (const { type, body } of excelRecords(file)) {
    if (type === TEXTS_RECORD || (type === MORE_RECORD && parts.length > 0)) parts.push(body);
    else if (parts.length > 0) break;
  }
  let part = 0;
  let at = 8;
  const more = () => part < parts.length;
  const skip = (count: number) => {
    at += count;
    while (more() && at >= parts[part]!.length) at -= parts[part++]!.length;
  };
  const byte = () => {
    const value = parts[part]?.[at] ?? 0;
    skip(1);
    return value;
  };
  let words = "";
  while (more()) {
    let left = byte() | (byte() << 8);
    let flags = byte();
    const styles = flags & 8 ? byte() | (byte() << 8) : 0;
    const extra = flags & 4 ? byte() + 256 * byte() + 65536 * byte() + 16777216 * byte() : 0;
    while (left > 0 && more()) {
      const width = 1 + (flags & 1);
      const here = Math.min(left, Math.ceil((parts[part]!.length - at) / width));
      if (width === 2) words += utf16.decode(parts[part]!.subarray(at, at + 2 * here));
      left -= here;
      skip(width * here);
      // A text that goes on in the next record starts there with new flags.
      if (left > 0) flags = byte();
    }
    skip(4 * styles + extra);
  }
  return words;
}
