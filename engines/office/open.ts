import JSZip from "jszip";
import { JobError, type ProblemCode } from "../errors";
import { isCompound, openCompound, type CompoundFile } from "./compound";
import { excelRecords, readModern, readOld, type FontsUsed, type Script } from "./fonts-used";
import { EXCEL_DEFAULT, unlock } from "./unlock";

export type OfficeApp = "word" | "powerpoint" | "excel";

/** LibreOffice goes by the ending, so it always gets the one that fits the content. */
export type OfficeEnding = "doc" | "docx" | "docm" | "rtf" | "ppt" | "pptx" | "pptm" | "xls" | "xlsx" | "xlsm" | "xlsb";

export interface OfficeFacts {
  ending: OfficeEnding;
  fonts: FontsUsed;
  /** Scripts that need a font from the user's computer. */
  scripts: Script[];
  /** Slides that will become a page. Only known for PPTX. */
  slides?: number;
  hiddenSlides?: number;
  /** An XLS that is hidden behind a password, which may be the well-known one. LibreOffice finds out. */
  maybeLocked?: boolean;
}

export type OpenOffice = { locked: true } | { locked: false; bytes: Uint8Array<ArrayBuffer>; facts: OfficeFacts };

const wrongKind: Record<OfficeApp, ProblemCode> = { word: "not-word", powerpoint: "not-powerpoint", excel: "not-excel" };

const modernTypes: { sign: RegExp; app: OfficeApp; plain: OfficeEnding; macro: OfficeEnding }[] = [
  { sign: /ContentType="application\/[^"]*word[^"]*\.main\+xml"/i, app: "word", plain: "docx", macro: "docm" },
  { sign: /ContentType="application\/[^"]*(presentation|powerpoint)[^"]*\.main\+xml"/i, app: "powerpoint", plain: "pptx", macro: "pptm" },
  { sign: /ContentType="application\/[^"]*(spreadsheet|excel)[^"]*\.main\+xml"/i, app: "excel", plain: "xlsx", macro: "xlsm" },
  { sign: /ContentType="application\/vnd\.ms-excel\.sheet\.binary[^"]*\.main"/i, app: "excel", plain: "xlsb", macro: "xlsb" },
];

const startsWith = (bytes: Uint8Array, text: string) => [...text].every((letter, at) => bytes[at] === letter.charCodeAt(0));

/** Files that LibreOffice would open without complaint, such as program code with the ending DOCX, are turned away here. */
async function openModern(bytes: Uint8Array<ArrayBuffer>, app: OfficeApp): Promise<OpenOffice> {
  let zip: JSZip;
  try {
    // LibreOffice opens files with damaged parts without a word, and leaves out what it cannot read.
    zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  } catch {
    throw new JobError("damaged-office");
  }
  const types = await zip.file("[Content_Types].xml")?.async("string");
  const found = modernTypes.find(({ sign }) => types && sign.test(types));
  if (found?.app !== app) throw new JobError(wrongKind[app]);
  try {
    const { fonts, scripts } = await readModern(zip);
    const facts: OfficeFacts = { ending: /macroEnabled/i.test(types!) ? found.macro : found.plain, fonts, scripts };
    if (app === "powerpoint") {
      const listed = ((await zip.file("ppt/presentation.xml")?.async("string")) ?? "").match(/<p:sldId /g)?.length ?? 0;
      let hiddenSlides = 0;
      for (const slide of zip.file(/^ppt\/slides\/slide\d+\.xml$/)) if (/<p:sld [^>]*\bshow="(0|false)"/.test(await slide.async("string"))) hiddenSlides++;
      if (listed === 0) throw new JobError("no-slides");
      if (hiddenSlides >= listed) throw new JobError("hidden-slides");
      Object.assign(facts, { slides: listed - hiddenSlides, hiddenSlides });
    }
    return { locked: false, bytes, facts };
  } catch (error) {
    // A part that cannot be unpacked.
    throw error instanceof JobError ? error : new JobError("damaged-office", undefined, String(error));
  }
}

const LOCKED_SLIDES = 0xf3d1c4df;
const LOCKED_BOOK = 0x2f;

function openOld(bytes: Uint8Array<ArrayBuffer>, file: CompoundFile, app: OfficeApp): OpenOffice {
  const found: OfficeApp | undefined = file.has("WordDocument") ? "word" : file.has("PowerPoint Document") ? "powerpoint" : file.has("Workbook") || file.has("Book") ? "excel" : undefined;
  if (found !== app) throw new JobError(wrongKind[app]);
  const number = (stream: string, at: number) => {
    const part = file.read(stream);
    if (part.length < at + 4) throw new JobError("damaged-office");
    return new DataView(part.buffer).getUint32(at, true);
  };
  if (app === "word" && number("WordDocument", 10) & 0x100) throw new JobError("locked-old-office");
  if (app === "powerpoint" && file.has("Current User") && number("Current User", 12) === LOCKED_SLIDES) throw new JobError("locked-old-office");
  const facts: OfficeFacts = { ending: app === "word" ? "doc" : app === "powerpoint" ? "ppt" : "xls", ...readOld(file) };
  if (app === "excel") for (const { type } of excelRecords(file)) if (type === LOCKED_BOOK) facts.maybeLocked = true;
  return { locked: false, bytes, facts };
}

/** Some programs save this older text format with the ending DOC. */
function openRtf(bytes: Uint8Array<ArrayBuffer>): OpenOffice {
  const fonts: FontsUsed = {};
  const looks = { froman: "serif", fswiss: "sans", fmodern: "mono" } as const;
  const text = new TextDecoder("latin1").decode(bytes);
  for (const [, look, name] of text.matchAll(/\{\\f\d+\\(f[a-z]+)[^;{}]*? ([^;\\{}]+);\}/g)) fonts[name!] = looks[look as keyof typeof looks] ?? "unknown";
  return { locked: false, bytes, facts: { ending: "rtf", fonts, scripts: [] } };
}

/** Looks inside an Office file: is it the right kind, is it locked, and which fonts does it use? */
export async function openOffice(bytes: Uint8Array<ArrayBuffer>, app: OfficeApp, password?: string): Promise<OpenOffice> {
  if (bytes.length === 0) throw new JobError("empty-file");
  if (startsWith(bytes, "PK")) return openModern(bytes, app);
  if (startsWith(bytes, "{\\rtf") && app === "word") return openRtf(bytes);
  if (!isCompound(bytes)) throw new JobError(wrongKind[app]);
  const file = openCompound(bytes);
  if (!file.has("EncryptedPackage")) return openOld(bytes, file, app);
  if (password !== undefined) {
    const opened = await unlock(file, password);
    if (!opened) throw new JobError("wrong-password");
    return openModern(opened, app);
  }
  // Excel protects the structure of a workbook this way, and opens it without asking for a password.
  const opened = app === "excel" ? await unlock(file, EXCEL_DEFAULT) : undefined;
  return opened ? openModern(opened, app) : { locked: true };
}
