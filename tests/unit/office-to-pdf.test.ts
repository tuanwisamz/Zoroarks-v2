import { createHash } from "node:crypto";
import JSZip from "jszip";
import { describe, expect, test } from "vitest";
import { JobError } from "@/engines/errors";
import { extraFilesFor, fontRules, isEmptyBox, standInsFor } from "@/engines/libreoffice/fonts";
import { fitSheet, localDates, nameFonts, prepareSheets, sheetWidth, shortDate, usesLetter } from "@/engines/office/fit-sheets";
import { openCompound } from "@/engines/office/compound";
import { readOld } from "@/engines/office/fonts-used";
import { openOffice, type OfficeApp } from "@/engines/office/open";
import { sha512 } from "@/engines/office/sha512";
import { listOf } from "@/lib/files/format";
import { pickFonts, type InstalledFont } from "@/lib/fonts/use-own-fonts";
import { lockLikeOffice2007, makeCompound, makeDocx, makePptx, makeXlsx, officeSample } from "../support/make-office";

const problemOf = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error instanceof JobError ? error.code : error;
  }
  return undefined;
};
const factsOf = async (bytes: Uint8Array<ArrayBuffer>, app: OfficeApp, password?: string) => {
  const opened = await openOffice(bytes, app, password);
  return opened.locked ? "locked" : opened.facts;
};
const text = (words: string) => new TextEncoder().encode(words);

describe("looking inside Office files", () => {
  test("goes by the content, not by the name", async () => {
    expect(await factsOf(await makeDocx(["Hi"], { font: "Verdana" }), "word")).toEqual({ ending: "docx", fonts: { Verdana: "unknown" }, scripts: [] });
    expect(await factsOf(await makeXlsx([{ columns: 1, rows: 1 }]), "excel")).toEqual({ ending: "xlsx", fonts: { Calibri: "sans" }, scripts: [] });
    expect(await factsOf(await makePptx([{ text: "One" }, { text: "Two", hidden: true }]), "powerpoint")).toMatchObject({ ending: "pptx", slides: 1, hiddenSlides: 1 });
    expect(await factsOf(text("{\\rtf1{\\fonttbl{\\f0\\froman Georgia;}}Hi}"), "word")).toEqual({ ending: "rtf", fonts: { Georgia: "serif" }, scripts: [] });
  });

  test("reads the old formats, with their fonts", async () => {
    expect(await factsOf(officeSample("letter.doc"), "word")).toMatchObject({ ending: "doc", fonts: { Verdana: "sans", "Times New Roman": "serif" }, scripts: [] });
    expect(await factsOf(officeSample("wide.xls"), "excel")).toMatchObject({ ending: "xls", fonts: { Verdana: "sans" }, scripts: [] });
    const slides = await factsOf(officeSample("slides.ppt"), "powerpoint");
    expect(slides).toMatchObject({ ending: "ppt" });
    expect(Object.keys((slides as { fonts: object }).fonts).length).toBeGreaterThan(0);
  });

  test("turns away files of another kind", async () => {
    const docx = await makeDocx(["Hi"]);
    expect(await problemOf(() => openOffice(docx, "excel"))).toBe("not-excel");
    expect(await problemOf(() => openOffice(docx, "powerpoint"))).toBe("not-powerpoint");
    expect(await problemOf(() => openOffice(officeSample("wide.xls"), "word"))).toBe("not-word");
    expect(await problemOf(() => openOffice(text("%PDF-1.7"), "word"))).toBe("not-word");
    expect(await problemOf(() => openOffice(text("print('hello')"), "word"))).toBe("not-word");
    expect(await problemOf(() => openOffice(new Uint8Array(0), "word"))).toBe("empty-file");
    const zip = new JSZip().file("a.txt", "x");
    expect(await problemOf(async () => openOffice((await zip.generateAsync({ type: "uint8array" })) as Uint8Array<ArrayBuffer>, "word"))).toBe("not-word");
  });

  test("notices damage that LibreOffice would hide", async () => {
    const docx = await makeDocx(Array.from({ length: 50 }, (_, index) => `Paragraph ${index}`));
    expect(await problemOf(() => openOffice(docx.slice(0, docx.length / 2), "word"))).toBe("damaged-office");
    const flipped = docx.slice();
    flipped[Math.floor(docx.length / 2)]! ^= 0xff;
    expect(await problemOf(() => openOffice(flipped, "word"))).toBe("damaged-office");
    expect(await problemOf(async () => openOffice(await makeDocx([], { body: "<w:document><w:body><w:p/>" }), "word"))).toBe("damaged-office");
    const doc = officeSample("letter.doc");
    expect(await problemOf(() => openOffice(doc.slice(0, 5000), "word"))).toBe("damaged-office");
    expect(await problemOf(() => openOffice(doc.slice(0, 100), "word"))).toBe("damaged-office");
  });

  test("does not hang on a file whose parts point to each other", async () => {
    const looped = makeCompound({ WordDocument: new Uint8Array(4096) });
    // The table is the last block. Block 0 now follows itself.
    new DataView(looped.buffer).setUint32(looped.length - 512, 0, true);
    expect(await problemOf(() => openOffice(looped, "word"))).toBe("damaged-office");
  });

  test("a presentation needs a slide that can be seen", async () => {
    expect(await problemOf(async () => openOffice(await makePptx([]), "powerpoint"))).toBe("no-slides");
    expect(await problemOf(async () => openOffice(await makePptx([{ text: "A", hidden: true }]), "powerpoint"))).toBe("hidden-slides");
  });

  test("finds scripts in the texts of an XLS and a PPT, but not in their numbers", async () => {
    const record = (type: number, ...body: number[]) => [type & 255, type >> 8, body.length & 255, body.length >> 8, ...body];
    const wide = (words: string) => [...new Uint8Array(Uint16Array.from(words, (letter) => letter.charCodeAt(0)).buffer)];
    const long = "x".repeat(3000);
    const texts = [
      ...record(0xfc, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0x4e, 0x4e, 4, 0, 9, 1, 0, ...wide("ab안")),
      ...record(0x3c, 1, ...wide("녕"), 1, 2, 3, 4, 184, 11, 1, ...wide(long)),
    ];
    const pad = (bytes: number[]) => Uint8Array.from([...bytes, ...Array<number>(Math.max(0, 4096 - bytes.length)).fill(0)]);
    const scripts = (name: string, bytes: number[]) => readOld(openCompound(makeCompound({ [name]: pad(bytes) }))).scripts;
    expect(scripts("Workbook", [...record(0x809), ...record(0x99, ...wide("你好你好你好")), ...texts, ...record(0x0a)])).toEqual(["korean"]);
    expect(scripts("PowerPoint Document", [7, 0, 0, 0xa0, 0x0f, 4, 0, 0, 0, ...wide("ไท")])).toEqual(["thai"]);
  });

  test("finds scripts that need a font from the computer", async () => {
    const scripts = async (words: string) => ((await factsOf(await makeDocx([words]), "word")) as { scripts: string[] }).scripts;
    expect(await scripts("Café Привет مرحبا")).toEqual([]);
    expect(await scripts("你好")).toEqual(["chinese"]);
    expect(await scripts("こんにちは 안녕 สวัสดี வணக்கம்")).toEqual(["japanese", "korean", "thai", "indic"]);
  });
});

describe("locked Office files", { timeout: 60_000 }, () => {
  test("our own SHA-512 is right for every length", () => {
    for (let length = 0; length < 300; length += 7) {
      const bytes = Uint8Array.from({ length }, (_, at) => (at * 37 + length) & 255);
      expect(Buffer.from(sha512(bytes)).toString("hex")).toBe(createHash("sha512").update(bytes).digest("hex"));
    }
  });

  test("opens a file that Word locked, but only with the right password", async () => {
    const bytes = officeSample("locked.docx");
    expect(await factsOf(bytes, "word")).toBe("locked");
    expect(await problemOf(() => openOffice(bytes, "word", "wrong"))).toBe("wrong-password");
    const opened = await openOffice(bytes, "word", "p4ss-word");
    if (opened.locked) throw new Error("still locked");
    expect(await (await JSZip.loadAsync(opened.bytes)).file("word/document.xml")!.async("string")).toContain("Secret letter");
  });

  test("opens a file locked the way of Office 2007, byte for byte", async () => {
    const docx = await makeDocx(["Old lock", "ü".repeat(3000)]);
    const locked = lockLikeOffice2007(docx, "pässword");
    expect(await factsOf(locked, "word")).toBe("locked");
    expect(await problemOf(() => openOffice(locked, "word", "password"))).toBe("wrong-password");
    expect(await openOffice(locked, "word", "pässword")).toMatchObject({ locked: false, bytes: docx });
  });

  test("opens a workbook with a protected structure without asking", async () => {
    const book = lockLikeOffice2007(await makeXlsx([{ columns: 2, rows: 2 }]), "VelvetSweatshop");
    expect(await factsOf(book, "excel")).toMatchObject({ ending: "xlsx" });
    expect(await factsOf(officeSample("structure.xls"), "excel")).toMatchObject({ ending: "xls", maybeLocked: true });
  });

  test("says when an old password cannot be opened", async () => {
    expect(await problemOf(() => openOffice(officeSample("locked.doc"), "word"))).toBe("locked-old-office");
    expect(await problemOf(() => openOffice(makeCompound({ EncryptedPackage: new Uint8Array(64), EncryptionInfo: Uint8Array.of(3, 0, 3, 0, 0, 0, 0, 0) }), "word", "x"))).toBe("locked-old-office");
  });
});

describe("fonts", () => {
  const used = (name: string, look: "serif" | "sans" | "mono" | "unknown" = "unknown") => standInsFor({ [name]: look }).map((found) => found.used)[0];

  test("replaces only what is missing", () => {
    expect(standInsFor({ Lato: "sans", "Liberation Sans": "sans", Wingdings: "unknown", "Montserrat SemiBold": "sans" })).toEqual([]);
    expect(standInsFor({ Aptos: "sans", Verdana: "sans" }, ["aptos"]).map(({ wanted }) => wanted)).toEqual(["Verdana"]);
  });

  test("chooses by name, then by look", () => {
    expect([used("Calibri"), used("Georgia"), used("Aptos"), used("Arial Black")]).toEqual(["Carlito", "Gelasio", "Open Sans", "Montserrat Black"]);
    expect([used("Unheard Of", "serif"), used("Unheard Of", "mono"), used("Unheard Of")]).toEqual(["Liberation Serif", "Liberation Mono", "Liberation Sans"]);
    expect([used("Noto Serif Bengali"), used("Fira Code"), used("PT Sans")]).toEqual(["Liberation Serif", "Liberation Mono", "Liberation Sans"]);
  });

  test("understands weights in a name", () => {
    expect(standInsFor({ "Open Sans Semi Bold": "sans" })[0]).toMatchObject({ used: "Open Sans SemiBold", twin: true });
    expect(standInsFor({ "Lato Heavy": "sans" })[0]).toMatchObject({ used: "Lato", bold: true, twin: false });
    expect(standInsFor({ "Verdana Light": "sans" })[0]).toMatchObject({ used: "DejaVu Sans", bold: false });
    expect(extraFilesFor(["Lato Black", "Arial"])).toEqual(["Lato_900Black.ttf", "Lato_900Black_Italic.ttf"]);
    expect(extraFilesFor(["Roboto"])).toHaveLength(4);
  });

  test("a strange name cannot break the rules", () => {
    expect(fontRules(standInsFor({ 'A&B <"x">': "sans" }))).toContain('<string>A&amp;B &lt;"x"&gt;</string>');
  });

  test("knows which letters become boxes", () => {
    const box = (letter: string, font: string) => isEmptyBox(letter.codePointAt(0)!, () => font);
    expect([box("你", "BAAAAA+LiberationSans"), box("a", "BAAAAA+LiberationSans"), box("你", "BAAAAA+MicrosoftYaHei"), box("न", "NotoSans-Regular")]).toEqual([true, false, false, false]);
  });

  test("lends only the fonts a file needs", () => {
    const font = (family: string, style = "Regular"): InstalledFont => ({ family, style, fullName: style === "Regular" ? family : `${family} ${style}`, postscriptName: `${family}-${style}`.replace(/ /g, ""), blob: async () => new Blob() });
    const installed = [font("Aptos"), font("Aptos", "Bold"), font("Aptos", "ExtraBold"), font("Calibri", "Light"), font("SimSun"), font("Arial")];
    const names = (wanted: string[], scripts: Parameters<typeof pickFonts>[2] = []) => pickFonts(installed, wanted, scripts).map(({ fullName }) => fullName);
    expect(names(["aptos"])).toEqual(["Aptos", "Aptos Bold"]);
    expect(names(["Calibri Light", "Nowhere"])).toEqual(["Calibri Light"]);
    expect(names([], ["chinese", "thai"])).toEqual(["SimSun"]);
  });
});

describe("sheets", () => {
  const sheet = (inside: string, columns = 3) =>
    `<worksheet><sheetData><row r="1">${Array.from({ length: columns }, (_, index) => `<c r="${String.fromCharCode(65 + index)}1"><v>1</v></c>`).join("")}</row></sheetData>${inside}</worksheet>`;
  const paper = { paper: "9" };

  test("measures what would be printed", () => {
    expect(sheetWidth(sheet("", 3), paper)).toBeCloseTo(3 * 51, -1);
    const wide = sheet("").replace("<sheetData>", '<cols><col min="1" max="2" width="20"/><col min="3" max="16384" width="0" hidden="1"/></cols><sheetData>');
    expect(sheetWidth(wide, paper)).toBeCloseTo(2 * 108.75, 0);
    expect(sheetWidth(wide, { ...paper, printed: [2, 2] })).toBeCloseTo(108.75, 0);
    expect(sheetWidth(sheet("", 1), { ...paper, drawnTo: 30 })).toBeGreaterThan(1400);
  });

  test("turns a wide sheet and makes it fit", () => {
    const fitted = fitSheet(sheet('<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/><headerFooter/>', 20), paper);
    expect(fitted).toContain('<worksheet><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
    expect(fitted).toContain('footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/><headerFooter/>');
  });

  test("keeps a sheet that fits, or that its author already fitted", () => {
    const own = '<pageSetup scale="50" orientation="portrait" paperSize="1"/>';
    expect(fitSheet(sheet(own, 10), paper)).toBe(sheet(own, 10));
    const fitted = sheet('<pageSetup paperSize="9" fitToHeight="3"/>', 20).replace("<sheetData>", '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetData>');
    expect(fitSheet(fitted, paper)).toBe(fitted);
  });

  test("fits every column when the scale of the author is too large", () => {
    const fitted = fitSheet(sheet('<pageSetup scale="90" orientation="landscape" r:id="rId1"/>', 26), paper);
    expect(fitted).toContain('<pageSetup orientation="landscape" r:id="rId1" paperSize="9" fitToWidth="1" fitToHeight="0"/>');
  });

  test("keeps other settings of the sheet", () => {
    const colored = sheet("", 20).replace("<sheetData>", '<sheetPr codeName="A"><tabColor rgb="FF0000"/></sheetPr><sheetData>');
    expect(fitSheet(colored, paper)).toContain('<sheetPr codeName="A"><tabColor rgb="FF0000"/><pageSetUpPr fitToPage="1"/></sheetPr>');
    expect(fitSheet(sheet("", 20).replace("<sheetData>", '<sheetPr codeName="A"/><sheetData>'), paper)).toContain('<sheetPr codeName="A"><pageSetUpPr fitToPage="1"/></sheetPr>');
  });

  test("writes short dates the way of the region", () => {
    expect([shortDate("en-US"), shortDate("en-GB"), shortDate("de-DE"), shortDate("ms-MY")]).toEqual(["m/d/yyyy", "dd/mm/yyyy", "d.m.yyyy", "d/m/yyyy"]);
    const styles = '<styleSheet x="1"><fonts/><cellXfs><xf numFmtId="14" a="1"/><xf numFmtId="164"/></cellXfs></styleSheet>';
    expect(localDates(styles, "en-GB")).toBe(
      '<styleSheet x="1"><numFmts><numFmt numFmtId="9000" formatCode="dd/mm/yyyy"/><numFmt numFmtId="9001" formatCode="dd/mm/yyyy hh:mm"/></numFmts><fonts/><cellXfs><xf numFmtId="9000" a="1"/><xf numFmtId="164"/></cellXfs></styleSheet>',
    );
    expect(localDates("<styleSheet><xf numFmtId=\"0\"/></styleSheet>", "en-GB")).toBe("<styleSheet><xf numFmtId=\"0\"/></styleSheet>");
  });

  test("gives a font without a name the main one, and picks the paper of the region", () => {
    expect(nameFonts('<fonts><font><name val="Aptos"/></font><font><b/></font></fonts>')).toBe('<fonts><font><name val="Aptos"/></font><font><b/><name val="Aptos"/></font></fonts>');
    expect([usesLetter("en-US"), usesLetter("fr-CA"), usesLetter("en-GB"), usesLetter("ms")]).toEqual([true, true, false, false]);
  });

  test("prepares a copy, and leaves the original alone", async () => {
    const original = await makeXlsx([{ columns: 30, rows: 3 }, { columns: 3, rows: 3 }]);
    const before = original.slice();
    const read = async (bytes: Uint8Array, index: number) => (await JSZip.loadAsync(bytes)).file(`xl/worksheets/sheet${index}.xml`)!.async("string");
    const fitted = await prepareSheets(original, { fit: true, language: "en-GB" });
    expect(await read(fitted, 1)).toContain("fitToPage");
    expect(await read(fitted, 2)).not.toContain("fitToPage");
    const plain = await prepareSheets(original, { fit: false, language: "en-US" });
    expect(await read(plain, 1)).toContain('<pageSetup paperSize="1"/>');
    expect(await read(plain, 1)).not.toContain("fitToPage");
    expect(original).toEqual(before);
  });
});

test("joins words into a list", () => expect([listOf(["a"]), listOf(["a", "b"]), listOf(["a", "b", "c"])]).toEqual(["a", "a and b", "a, b and c"]));
