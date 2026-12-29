import { beforeAll, describe, expect, test } from "vitest";
import { blobSource } from "@/engines/byte-source";
import { JobError } from "@/engines/errors";
import { inspectPdf } from "@/engines/mupdf/open";
import { convertWithPython } from "@/engines/pymupdf/convert";
import type { Python, PythonTask } from "@/engines/pymupdf/load";
import { resultName } from "@/lib/download/names";
import { pageList } from "@/lib/files/format";
import { lockPdf, mupdf } from "../support/engines";
import { columnsPdf, plainPdf, reportPdf, richPdf, scanPdf } from "../support/make-pdf";
import { cellsOf, openOffice, wordsIn } from "../support/office";
import { newPython } from "../support/python";

const START_TIME = 60_000;

const problemOf = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return error instanceof JobError ? error.code : error;
  }
  return undefined;
};

/** Every tool starts Python once, and uses it for all its tests. */
const started = new Map<PythonTask, Python>();
beforeAll(async () => {
  const tasks: PythonTask[] = ["to-word", "to-powerpoint", "to-excel", "to-markdown"];
  await Promise.all(tasks.map(async (task) => started.set(task, await newPython(task))));
}, START_TIME);
const pythonFor = (task: PythonTask) => () => started.get(task)!;

describe("PDF to Word", () => {
  const python = pythonFor("to-word");
  const convert = (bytes: Uint8Array, password?: string) => convertWithPython(python(), "to-word", { bytes, password });

  test("keeps the text in order, with headings, lists, links and tables", async () => {
    const { bytes, ...facts } = convert(reportPdf());
    expect(facts).toEqual({ pages: 2, boxes: [], pictures: [], scanned: [] });
    const file = await openOffice(bytes);
    const xml = await file.read("word/document.xml");
    expect(wordsIn(xml)).toEqual([
      "Quarterly report",
      "Summary",
      "Sales grew in every region of the country during this quarter. Read more on our own website if you want to know the numbers of last year.",
      "•\tFirst point about the north",
      "•\tSecond point about the south",
      "Figures",
      ...["Region", "Units", "Sales", "Change", "North", "12", "1,200.50", "+12.5%", "South", "7", "980.00", "-3.2%"],
      "1",
      "Outlook",
      "The next quarter looks calm.",
      "2",
    ]);
    expect(xml.match(/<w:tbl>/g)).toHaveLength(1);
    expect(xml.match(/<w:tc>/g)).toHaveLength(12);
    expect(xml.match(/<w:outlineLvl w:val="0"\/>/g)).toHaveLength(1);
    expect(xml.match(/<w:outlineLvl w:val="1"\/>/g)).toHaveLength(3);
    expect(xml.includes('<w:b/><w:sz w:val="22"/>')).toBe(true);
    expect(xml.includes('w:fill="FFFF00"')).toBe(true);
    expect(await file.read("word/_rels/document.xml.rels")).toContain("https://example.com/");
    expect(xml.match(/<w:sectPr/g)).toHaveLength(2);
  });

  test("puts a wide title above two real columns", async () => {
    const { bytes, ...facts } = convert(columnsPdf());
    expect(facts).toEqual({ pages: 1, boxes: [], pictures: [], scanned: [] });
    const xml = await (await openOffice(bytes)).read("word/document.xml");
    // The title has a section of its own, and the columns have another one on the same page.
    expect(xml.match(/<w:type w:val="[a-zA-Z]+"\/>/g)).toEqual(['<w:type w:val="nextPage"/>', '<w:type w:val="continuous"/>']);
    expect(xml.match(/<w:cols w:num="2"/g)).toHaveLength(1);
    const words = wordsIn(xml).join(" ");
    expect(words.indexOf("Left column line 24")).toBeGreaterThan(words.indexOf("both of the columns"));
    expect(words.indexOf("Right column line 1 ")).toBeGreaterThan(words.indexOf("Left column line 24"));
  });

  test("shows scans as pictures, but uses words that a scanner program put in", async () => {
    const plain = convert(scanPdf({ pages: 2 }));
    expect(plain.scanned).toEqual([]);
    const pictures = await openOffice(plain.bytes);
    expect(pictures.parts("word/media/").length).toBeGreaterThan(0);
    expect(wordsIn(await pictures.read("word/document.xml"))).toEqual([]);

    const read = convert(scanPdf({ pages: 2, hidden: "Words from the scanner", textPage: "A normal page" }));
    expect(read.scanned).toEqual([1, 2]);
    expect(wordsIn(await (await openOffice(read.bytes)).read("word/document.xml"))).toEqual(["Words from the scanner", "Words from the scanner", "A normal page"]);
  });

  test("handles turned pages, form fields and empty pages", async () => {
    // The text of this page lies on its side, so the page is turned until it can be read.
    const turned = convert(plainPdf({ pages: 1, label: "Turned", rotate: 90 }));
    const xml = await (await openOffice(turned.bytes)).read("word/document.xml");
    expect(xml.includes('<w:pgSz w:w="12240" w:h="15840"')).toBe(true);
    expect(wordsIn(xml)).toEqual(["Turned page 1"]);
    const filled = convert(richPdf({ label: "Form", value: "Ann" }));
    expect(filled.pages).toBe(3);
    expect(wordsIn(await (await openOffice(filled.bytes)).read("word/document.xml"))).toContain("Ann");
  });

  test("opens a locked PDF with the right password only, and names other problems", () => {
    const locked = lockPdf(plainPdf({ pages: 1, label: "Secret" }), "right");
    expect(convert(locked, "right").pages).toBe(1);
    expect(problemOf(() => convert(locked, "wrong"))).toBe("wrong-password");
    expect(problemOf(() => convert(locked))).toBe("wrong-password");
    expect(problemOf(() => convert(new TextEncoder().encode("%PDF-1.7 nothing here")))).toBe("damaged");
    expect(problemOf(() => convert(new Uint8Array()))).toBe("empty-file");
  });

  test("reports progress page by page", () => {
    const seen: number[] = [];
    convertWithPython(python(), "to-word", { bytes: plainPdf({ pages: 5, label: "P" }) }, (percent) => seen.push(percent));
    expect(seen).toEqual([18, 36, 54, 72, 90]);
  });
});

describe("PDF to PowerPoint", () => {
  const python = pythonFor("to-powerpoint");
  const convert = (bytes: Uint8Array) => convertWithPython(python(), "to-powerpoint", { bytes });

  test("makes one slide of every page, with text that can be edited", async () => {
    const { bytes, ...facts } = convert(reportPdf());
    expect(facts).toEqual({ pages: 2, flat: 0, scans: [] });
    const file = await openOffice(bytes);
    expect(file.parts("ppt/slides/slide")).toHaveLength(2);
    expect(await file.read("ppt/presentation.xml")).toContain('<p:sldSz cx="7772400" cy="10058400"');
    const words = wordsIn(await file.read("ppt/slides/slide1.xml"));
    expect(words).toEqual(expect.arrayContaining(["Quarterly report", "First point about the north", "1,200.50"]));
    expect(wordsIn(await file.read("ppt/slides/slide2.xml"))).toEqual(["Outlook", "The next quarter looks calm.", "2"]);
  });

  test("says which slides are only pictures", async () => {
    const { bytes, scans } = convert(scanPdf({ pages: 1, textPage: "A normal page" }));
    expect(scans).toEqual([1]);
    const file = await openOffice(bytes);
    expect(await file.read("ppt/slides/slide1.xml")).toContain("<p:pic>");
    expect(wordsIn(await file.read("ppt/slides/slide2.xml"))).toEqual(["A normal page"]);
  });
});

describe("PDF to Excel", () => {
  const python = pythonFor("to-excel");

  test("turns a table into cells, and numbers into real numbers", async () => {
    const { bytes, ...facts } = convertWithPython(python(), "to-excel", { bytes: reportPdf() });
    expect(facts).toEqual({ pages: 2, tables: 1 });
    expect(await cellsOf(bytes)).toEqual({
      ...{ A1: "Region", B1: "Units", C1: "Sales", D1: "Change" },
      ...{ A2: "North", B2: 12, C2: 1200.5, D2: 0.125 },
      ...{ A3: "South", B3: 7, C3: 980, D3: -0.032 },
    });
  });

  test("puts all tables on one sheet when asked", async () => {
    const { bytes } = convertWithPython(python(), "to-excel", { bytes: reportPdf(), oneSheet: true });
    expect((await openOffice(bytes)).parts("xl/worksheets/sheet")).toHaveLength(1);
    expect(await cellsOf(bytes)).toMatchObject({ A1: "Page 1", A2: "Region", C3: 1200.5 });
  });

  test("says so when there is no table", () => {
    expect(problemOf(() => convertWithPython(python(), "to-excel", { bytes: plainPdf({ pages: 2, label: "P" }) }))).toBe("no-tables");
  });
});

describe("PDF to Markdown", () => {
  const python = pythonFor("to-markdown");
  const convert = (bytes: Uint8Array) => convertWithPython(python(), "to-markdown", { bytes });

  test("keeps headings, lists, links and tables, and drops page numbers", () => {
    const { bytes, ...facts } = convert(reportPdf());
    expect(facts).toEqual({ pages: 2, empty: [], scanned: [] });
    expect(new TextDecoder().decode(bytes).trim().split(/\n+/)).toEqual([
      "# Quarterly report",
      "## Summary",
      "Sales grew in **every region** of the country during this quarter. Read more on our [own website](https://example.com/) if you want to know the numbers of last year.",
      "- First point about the north",
      "- Second point about the south",
      "## Figures",
      "| **Region** | **Units** | **Sales** | **Change** |",
      "| --- | --- | --- | --- |",
      "| North | 12 | 1,200.50 | +12.5% |",
      "| South | 7 | 980.00 | -3.2% |",
      "## Outlook",
      "The next quarter looks calm.",
    ]);
  });

  test("names pages without text, and refuses a PDF without any", () => {
    expect(convert(scanPdf({ pages: 2, textPage: "A normal page" })).empty).toEqual([1, 2]);
    expect(problemOf(() => convert(scanPdf({ pages: 2 })))).toBe("no-text");
  });

  test("never makes an empty file when every page holds only the same line", () => {
    const { bytes } = convert(plainPdf({ pages: 5, label: "Holiday" }));
    expect(new TextDecoder().decode(bytes)).toContain("Holiday page 5");
  });
});

describe("before the work starts", () => {
  const scanned = (pdf: Uint8Array<ArrayBuffer>) =>
    // blobSource needs a worker, so the bytes are read directly here.
    inspectPdf(mupdf, { size: pdf.length, read: (offset, length) => pdf.subarray(offset, offset + length) } as ReturnType<typeof blobSource>, undefined, true).scanned;

  test("finds scans", () => {
    expect(scanned(scanPdf({ pages: 3 }))).toBe("all");
    expect(scanned(scanPdf({ pages: 3, textPage: "Words" }))).toBe("some");
    // The only page with words is not among the pages that are looked at first.
    expect(scanned(scanPdf({ pages: 250, textPage: "Words" }))).toBe("some");
    expect(scanned(scanPdf({ pages: 2, hidden: "Words" }))).toBeUndefined();
    expect(scanned(plainPdf({ pages: 2, label: "P" }))).toBeUndefined();
  });

  test("writes page numbers and file names in words", () => {
    expect(pageList([2])).toBe("Page 2");
    expect(pageList([1, 2])).toBe("Pages 1 and 2");
    expect(pageList([4, 5, 6, 9])).toBe("Pages 4-6 and 9");
    expect(pageList([1, 3, 4, 7, 8, 9])).toBe("Pages 1, 3, 4 and 7-9");
    expect(pageList(Array.from({ length: 40 }, (_, index) => 3 * index + 1))).toBe("40 pages");
    expect(resultName("Report 2026.PDF", undefined, "docx")).toBe("Report 2026.docx");
  });
});
