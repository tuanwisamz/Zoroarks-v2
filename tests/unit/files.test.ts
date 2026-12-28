import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { resultName, uniqueNames } from "@/lib/download/names";
import { packZip } from "@/lib/download/save";
import { formatSize, plural, splitName } from "@/lib/files/format";
import { changeFiles, type FileItem } from "@/lib/files/use-file-list";
import { tools } from "@/lib/tools";

const item = (id: string, password?: string): FileItem => ({
  id,
  file: new File([], `${id}.pdf`),
  password,
  state: { status: "checking" },
});
const ids = (items: FileItem[]) => items.map(({ id }) => id).join("");

describe("names", () => {
  it.each([
    ["report.pdf", "report-merged.pdf"],
    ["Q3.final.PDF", "Q3.final-merged.pdf"],
    ["no ending", "no ending-merged.pdf"],
    [".pdf", ".pdf-merged.pdf"],
    ["laporan akhir 报告.pdf", "laporan akhir 报告-merged.pdf"],
  ])("%s becomes %s", (original, result) => expect(resultName(original, "merged")).toBe(result));

  it("numbers repeated names, also when only the letter case differs", () => {
    expect(uniqueNames(["a.pdf", "A.pdf", "a.pdf", "a (1).pdf"])).toEqual(["a.pdf", "A (1).pdf", "a (2).pdf", "a (1) (1).pdf"]);
  });

  it("splits only long names, and never through a letter", () => {
    expect(splitName("short.pdf")).toEqual({ start: "short.pdf", end: "" });
    // The narrowest file row cannot fit this one whole.
    expect(splitName("Annual report 2026.pdf").end).toBe("ort 2026.pdf");
    const long = "📄".repeat(40) + ".pdf";
    const { start, end } = splitName(long);
    expect(start + end).toBe(long);
    expect(end.endsWith(".pdf")).toBe(true);
    expect(end).not.toContain("\uFFFD");
  });
});

describe("sizes", () => {
  it.each([
    [0, "0 bytes"],
    [1023, "1,023 bytes"],
    [1536, "1.5 KB"],
    [150 * 1024 * 1024, "150 MB"],
    [3 * 1024 ** 4, "3,072 GB"],
  ])("%d is %s", (bytes, text) => expect(formatSize(bytes)).toBe(text));

  it("uses the right word for one", () => {
    expect([plural(1, "page"), plural(2, "page"), plural(1200, "page")]).toEqual(["1 page", "2 pages", "1,200 pages"]);
  });
});

describe("file list", () => {
  const abc = [item("a", "secret"), item("b"), item("c")];

  it("moves files up and down, and ignores places that do not exist", () => {
    expect(ids(changeFiles(abc, { type: "move", id: "a", to: 2 }))).toBe("bca");
    expect(ids(changeFiles(abc, { type: "move", id: "c", to: 0 }))).toBe("cab");
    expect(ids(changeFiles(abc, { type: "move", id: "a", to: 3 }))).toBe("abc");
    expect(ids(changeFiles(abc, { type: "move", id: "a", to: -1 }))).toBe("abc");
  });

  it("forgets every password", () => {
    expect(JSON.stringify(changeFiles(abc, { type: "forget-passwords" }))).not.toContain("secret");
  });
});

it("packs files into a ZIP without losing one to a repeated name", async () => {
  const file = (text: string) => new Blob([text]);
  const packed = await packZip([
    { name: "a.pdf", file: file("one") },
    { name: "a.pdf", file: file("two") },
  ]);
  const zip = await JSZip.loadAsync(await packed.arrayBuffer());
  expect(Object.keys(zip.files)).toEqual(["a.pdf", "a (1).pdf"]);
  expect(await zip.file("a (1).pdf")?.async("text")).toBe("two");
});

it("lists all 19 tools once", () => {
  expect(new Set(tools.map(({ id }) => id)).size).toBe(19);
});
