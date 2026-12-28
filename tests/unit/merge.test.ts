import { describe, expect, it } from "vitest";
import { bytesSource } from "@/engines/byte-source";
import { mergePdfs } from "@/engines/merge";
import { inspectPdf } from "@/engines/mupdf/open";
import type { JoinInput } from "@/engines/qpdf/join";
import { describePdf, lockPdf, mupdf, newQpdf } from "../support/engines";
import { plainPdf, richPdf } from "../support/make-pdf";

const merge = (inputs: JoinInput[], onProgress = () => {}) => mergePdfs(mupdf, newQpdf, inputs, onProgress);
const texts = (bytes: Uint8Array) => describePdf(bytes).pages.map((page) => page.text);

describe("merge", () => {
  it("joins files in the chosen order", async () => {
    const result = await merge([
      { data: plainPdf({ pages: 2, label: "B" }) },
      { data: plainPdf({ pages: 1, label: "A" }) },
      { data: plainPdf({ pages: 2, label: "B" }) },
    ]);
    expect(result.pages).toBe(5);
    expect(texts(result.bytes)).toEqual(["B page 1", "B page 2", "A page 1", "B page 1", "B page 2"]);
  });

  it("keeps links, comments, form fields and bookmarks of every file", async () => {
    const result = await merge([
      { data: richPdf({ label: "A", value: "Ann" }) },
      { data: plainPdf({ pages: 2, label: "P" }) },
      { data: richPdf({ label: "B", value: "Bob" }) },
    ]);
    const { pages, bookmarks, repaired } = describePdf(result.bytes);
    expect(repaired).toBe(false);
    expect(result.bookmarksLost).toBe(false);
    // Web link, link to the third page of the same file, named link to its second page.
    expect(pages[0]?.links).toEqual(["https://example.com/", 3, 2]);
    expect(pages[5]?.links).toEqual(["https://example.com/", 8, 7]);
    expect(pages[0]?.comments).toEqual(["Highlight"]);
    expect(pages[5]?.comments).toEqual(["Highlight"]);
    expect(pages[1]?.fields).toEqual([["name", "Ann"]]);
    // Renamed, because two fields with one name would share one value.
    expect(pages[6]?.fields).toEqual([["name+1", "Bob"]]);
    expect(bookmarks).toEqual([
      ["A start", 1, [["A end", 3]]],
      ["B start", 6, [["B end", 8]]],
    ]);
    expect(new TextDecoder("latin1").decode(result.bytes)).not.toMatch(/\bnan\b/i);
  });

  it("keeps the rotation and crop of each page", async () => {
    const rotated = plainPdf({ pages: 1, label: "R", rotate: 90 });
    const cropped = plainPdf({ pages: 1, label: "C", cropBox: [50, 400, 550, 780] });
    const result = await merge([{ data: rotated }, { data: cropped }]);
    const bounds = describePdf(result.bytes).pages.map((page) => page.bounds);
    expect(bounds).toEqual([describePdf(rotated).pages[0]?.bounds, describePdf(cropped).pages[0]?.bounds]);
  });

  it("opens locked files with their password and leaves the result unlocked", async () => {
    const password = "päss wörd";
    const locked = lockPdf(richPdf({ label: "L", value: "Lea" }), password);
    const result = await merge([{ data: locked, password }, { data: plainPdf({ pages: 1, label: "A" }) }]);
    const description = describePdf(result.bytes);
    expect(description.locked).toBe(false);
    expect(description.pages).toHaveLength(4);
    expect(description.bookmarks).toEqual([["L start", 1, [["L end", 3]]]]);
  });

  it("names the file that has a wrong password", async () => {
    const locked = lockPdf(plainPdf({ pages: 1, label: "L" }), "right");
    const inputs = [{ data: plainPdf({ pages: 1, label: "A" }) }, { data: locked, password: "wrong" }];
    await expect(merge(inputs)).rejects.toMatchObject({ code: "wrong-password", item: 1 });
  });

  it("joins damaged files after recovering them, and keeps their bookmarks", async () => {
    const whole = richPdf({ label: "D", value: "Dan" });
    const cut = whole.slice(0, new TextDecoder("latin1").decode(whole).lastIndexOf("xref\n0"));
    const result = await merge([{ data: plainPdf({ pages: 1, label: "A" }) }, { data: cut }, { data: cut }]);
    const description = describePdf(result.bytes);
    expect(description.repaired).toBe(false);
    expect(description.pages.map((page) => page.text)).toEqual(["A page 1", ...[1, 2, 3, 1, 2, 3].map((page) => `D page ${page}`)]);
    expect(description.bookmarks).toEqual([
      ["D start", 2, [["D end", 4]]],
      ["D start", 5, [["D end", 7]]],
    ]);
  });

  it("gives a file that qpdf rejects a second chance", async () => {
    const data = plainPdf({ pages: 2, label: "A" });
    let runs = 0;
    const picky = async () => {
      const engine = await newQpdf();
      if (++runs === 1) {
        engine.qpdf.callMain = () => {
          engine.output.onLine("qpdf: /memory/1.pdf: cannot be read");
          return 2;
        };
      }
      return engine;
    };
    const result = await mergePdfs(mupdf, picky, [{ data }, { data }], () => {});
    expect(runs).toBe(2);
    expect(texts(result.bytes)).toEqual(["A page 1", "A page 2", "A page 1", "A page 2"]);
  });

  it("leaves the original bytes unchanged", async () => {
    const original = richPdf({ label: "A", value: "Ann" });
    const copy = original.slice();
    await merge([{ data: original }, { data: original }]);
    expect(original).toEqual(copy);
  });

  it("reports progress that only goes up and ends at 100", async () => {
    const seen: number[] = [];
    await mergePdfs(mupdf, newQpdf, [{ data: richPdf({ label: "A", value: "x" }) }, { data: plainPdf({ pages: 30, label: "B" }) }], (_, percent) => seen.push(percent));
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(seen.at(-1)).toBe(100);
    expect(seen.length).toBeGreaterThan(5);
  });
});

describe("checking a file", () => {
  const inspect = (bytes: Uint8Array, password?: string) => inspectPdf(mupdf, bytesSource(bytes), password);

  it("counts pages", () => {
    expect(inspect(plainPdf({ pages: 12, label: "A" }))).toEqual({ locked: false, pages: 12, repaired: false });
  });

  it("asks for a password, then accepts the right one only", () => {
    const locked = lockPdf(plainPdf({ pages: 3, label: "L" }), "right");
    expect(inspect(locked)).toMatchObject({ locked: true });
    expect(inspect(locked, "right")).toMatchObject({ locked: false, pages: 3 });
    expect(() => inspect(locked, "wrong")).toThrowError(expect.objectContaining({ code: "wrong-password" }));
  });

  it("recovers a file whose ending is missing, and says so", () => {
    const whole = plainPdf({ pages: 3, label: "A" });
    const cut = whole.slice(0, new TextDecoder("latin1").decode(whole).indexOf("xref"));
    expect(inspect(cut)).toEqual({ locked: false, pages: 3, repaired: true });
  });

  it.each([
    ["not-pdf", new TextEncoder().encode("Just some text, saved as report.pdf")],
    ["empty-file", new Uint8Array(0)],
    ["damaged", new TextEncoder().encode("%PDF-1.7\n" + "broken ".repeat(500))],
  ])("reports %s", (code, bytes) => {
    expect(() => inspect(bytes)).toThrowError(expect.objectContaining({ code }));
  });
});
