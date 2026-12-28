import { describe, expect, it } from "vitest";
import { editPdf } from "@/engines/edit-pdf";
import type { NumberPlace, PageEdit } from "@/engines/mupdf/edit-pages";
import { pickPages } from "@/engines/pick-pages";
import { pageList } from "@/engines/qpdf/pick";
import type { PdfSource } from "@/engines/source";
import { describePdf, everythingIn, findText, lockPdf, mupdf, newQpdf } from "../support/engines";
import { plainPdf, richPdf, taggedPdf } from "../support/make-pdf";

async function pick(input: PdfSource, ...groups: number[][]) {
  const files: Uint8Array[] = [];
  await pickPages(mupdf, newQpdf, input, groups, (bytes) => files.push(bytes), () => {});
  return files;
}
const pickOne = async (data: Uint8Array, pages: number[]) => (await pick({ data }, pages))[0]!;
const edit = (data: Uint8Array, change: PageEdit, password?: string) => editPdf(mupdf, { data, password }, change, () => {}).bytes;
const texts = (bytes: Uint8Array) => describePdf(bytes).pages.map((page) => page.text);
const cutEnding = (bytes: Uint8Array) => bytes.slice(0, new TextDecoder("latin1").decode(bytes).lastIndexOf("xref\n0"));

describe("page lists for qpdf", () => {
  it.each([
    [[0, 1, 2, 6], "1-3,7"],
    [[4, 3, 2, 0], "5-3,1"],
    [[0], "1"],
    [[1, 0, 1, 2], "2-1,2-3"],
  ])("%j becomes %s", (pages, list) => expect(pageList(pages)).toBe(list));
});

describe("taking pages", () => {
  const rich = richPdf({ label: "A", value: "PRIVATE" });

  it("leaves no trace of the pages that were removed", async () => {
    const result = await pickOne(rich, [0, 2]);
    expect(texts(result)).toEqual(["A page 1", "A page 3"]);
    expect(everythingIn(rich)).toMatch(/A page 2[^]*PRIVATE|PRIVATE[^]*A page 2/);
    expect(everythingIn(result)).not.toMatch(/A page 2|PRIVATE/);
  });

  it("keeps bookmarks, links and comments, except those that lead to a missing page", async () => {
    const withoutTwo = describePdf(await pickOne(rich, [0, 2]));
    expect(withoutTwo.pages[0]?.links).toEqual(["https://example.com/", 2]);
    expect(withoutTwo.pages[0]?.comments).toEqual(["Highlight"]);
    expect(withoutTwo.bookmarks).toEqual([["A start", 1, [["A end", 2]]]]);

    const withoutThree = describePdf(await pickOne(rich, [0, 1]));
    expect(withoutThree.pages[0]?.links).toEqual(["https://example.com/", 2]);
    expect(withoutThree.bookmarks).toEqual([["A start", 1]]);
    expect(withoutThree.pages[1]?.fields).toEqual([["name", "PRIVATE"]]);

    // The first bookmark lost its page, but still holds one that works.
    const [heading] = describePdf(await pickOne(rich, [2])).bookmarks as [string, number, unknown][];
    expect(heading?.[0]).toBe("A start");
    expect(heading?.[2]).toEqual([["A end", 1]]);

    expect(describePdf(await pickOne(rich, [1])).bookmarks).toEqual([]);
  });

  it("keeps everything when pages only change places", async () => {
    const { pages, bookmarks } = describePdf(await pickOne(rich, [2, 1, 0]));
    expect(pages.map(({ text }) => text)).toEqual(["A page 3", "A page 2", "A page 1"]);
    expect(pages[2]?.links).toEqual(["https://example.com/", 1, 2]);
    expect(pages[1]?.fields).toEqual([["name", "PRIVATE"]]);
    expect(bookmarks).toEqual([["A start", 3, [["A end", 1]]]]);
  });

  it("keeps the reading tags of the pages that stay, and only those", async () => {
    const result = await pickOne(taggedPdf({ pages: 4, label: "T" }), [1, 3]);
    const inside = everythingIn(result);
    expect(inside).toMatch(/T tag 2/);
    expect(inside).toMatch(/T tag 4/);
    expect(inside).not.toMatch(/T tag [13]/);
    const root = mupdf.Document.openDocument(result, "application/pdf").asPDF()!.getTrailer().get("Root");
    expect(root.get("Lang").asString()).toBe("en");
    const parents = root.get("StructTreeRoot", "ParentTree", "Nums");
    expect([parents.get(0).asNumber(), parents.get(2).asNumber()]).toEqual([1, 3]);
    expect(parents.get(1).get(0).get("ActualText").asString()).toBe("T tag 2");
  });

  it("makes several files in one go, and pages may repeat between them", async () => {
    const files = await pick({ data: plainPdf({ pages: 6, label: "S" }) }, [0, 1, 2], [2, 3], [5]);
    expect(files.map(texts)).toEqual([["S page 1", "S page 2", "S page 3"], ["S page 3", "S page 4"], ["S page 6"]]);
  });

  it("opens locked and damaged files", async () => {
    const locked = lockPdf(rich, "päss");
    const [unlocked] = await pick({ data: locked, password: "päss" }, [1]);
    expect(describePdf(unlocked!)).toMatchObject({ locked: false, pages: [{ text: "A page 2" }] });
    expect(describePdf((await pick({ data: locked, password: "päss" }, [1, 0, 2]))[0]!).locked).toBe(false);
    await expect(pick({ data: locked, password: "wrong" }, [0])).rejects.toMatchObject({ code: "wrong-password" });
    expect(texts(await pickOne(cutEnding(rich), [0, 2]))).toEqual(["A page 1", "A page 3"]);
  });
});

describe("turning pages", () => {
  it("adds to the turn a page already has", () => {
    const bytes = edit(plainPdf({ pages: 3, label: "R", rotate: 90 }), { kind: "rotate", turns: [90, 0, 270] });
    const { pages } = describePdf(bytes);
    expect(pages.map(({ bounds }) => bounds)).toEqual([
      [0, 0, 612, 792],
      [0, 0, 792, 612],
      [0, 0, 612, 792],
    ]);
    const root = mupdf.Document.openDocument(bytes, "application/pdf").asPDF()!;
    expect([0, 1, 2].map((page) => root.findPage(page).get("Rotate").asNumber())).toEqual([180, 90, 0]);
  });

  it("turns a whole file and keeps everything else, also from a locked file", () => {
    const before = richPdf({ label: "R", value: "x" });
    const after = describePdf(edit(lockPdf(before, "p"), { kind: "rotate", turns: 180 }, "p"));
    const original = describePdf(before);
    expect(after.locked).toBe(false);
    expect(after.bookmarks).toEqual(original.bookmarks);
    expect(after.pages[0]?.links).toEqual(original.pages[0]?.links);
    expect(after.pages[1]?.fields).toEqual(original.pages[1]?.fields);
  });
});

describe("cropping", () => {
  // The text "C page 1" sits near the top left of the page before it is turned.
  const frame = { left: 0.1, top: 0.05, right: 0.6, bottom: 0.4 };

  it.each([0, 90, 180, 270])("keeps the framed part of a page turned by %i degrees", (rotate) => {
    const source = plainPdf({ pages: 1, label: "C", rotate, cropBox: [0, 100, 600, 792] });
    const [width, height] = rotate % 180 ? [692, 600] : [600, 692];
    const before = findText(source, 0, "C page 1");
    const bytes = edit(source, { kind: "crop", frame });
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = describePdf(bytes).pages[0]!.bounds;
    expect(x1 - x0).toBeCloseTo(0.5 * width, 0);
    expect(y1 - y0).toBeCloseTo(0.35 * height, 0);
    const after = findText(bytes, 0, "C page 1");
    if (rotate === 0) {
      expect(after!.left).toBeCloseTo(before!.left - 0.1 * width, 0);
      expect(after!.top).toBeCloseTo(before!.top - 0.05 * height, 0);
    }
    // The text stays only where the frame covers it.
    const inside = before!.left > 0.1 * width && before!.right < 0.6 * width && before!.top > 0.05 * height && before!.bottom < 0.4 * height;
    const shown = !!after && after.left >= -1 && after.top >= -1 && after.right <= x1 - x0 + 1 && after.bottom <= y1 - y0 + 1;
    expect(shown).toBe(inside);
  });

  it("crops only the chosen pages", () => {
    const { pages } = describePdf(edit(plainPdf({ pages: 3, label: "C" }), { kind: "crop", frame, pages: [1] }));
    expect(pages.map(({ bounds }) => Math.round((bounds[2] ?? 0) - (bounds[0] ?? 0)))).toEqual([612, 306, 612]);
  });
});

describe("page numbers", () => {
  const number = (data: Uint8Array, place: NumberPlace, first = 1, size = 12) => edit(data, { kind: "number", place, size, first });

  it("counts from the chosen number", () => {
    expect(texts(number(plainPdf({ pages: 3, label: "N" }), "bottom-center", 9))).toEqual(["N page 1\n\n9", "N page 2\n\n10", "N page 3\n\n11"]);
  });

  const cases = [0, 90, 180, 270].flatMap((rotate) =>
    (["top-left", "top-right", "bottom-center", "bottom-right"] as const).map((place) => [rotate, place] as const),
  );
  it.each(cases)("on a cropped page turned by %i degrees, %s is in the right place and upright", (rotate, place) => {
    const bytes = number(plainPdf({ pages: 1, label: "N", rotate, cropBox: [50, 100, 550, 700] }), place, 147);
    const [width, height] = rotate % 180 ? [600, 500] : [500, 600];
    const found = findText(bytes, 0, "147")!;
    expect(found.right - found.left).toBeCloseTo(3 * 0.556 * 12, 0);
    expect(found.right - found.left).toBeGreaterThan(found.bottom - found.top);
    const [edge, side] = place.split("-");
    // The engine reports whole points, so allow for rounding.
    if (side === "left") expect(Math.abs(found.left - 30)).toBeLessThan(2);
    if (side === "right") expect(Math.abs(found.right - (width! - 30))).toBeLessThan(2);
    if (side === "center") expect(Math.abs((found.left + found.right) / 2 - width! / 2)).toBeLessThan(2);
    if (edge === "top") expect(found.top).toBeGreaterThan(20);
    if (edge === "top") expect(found.bottom).toBeLessThan(50);
    if (edge === "bottom") expect(found.top).toBeGreaterThan(height! - 50);
    if (edge === "bottom") expect(found.bottom).toBeLessThan(height! - 20);
  });

  it("keeps links, form fields and bookmarks", () => {
    const before = describePdf(richPdf({ label: "N", value: "Ann" }));
    const after = describePdf(number(richPdf({ label: "N", value: "Ann" }), "top-right"));
    expect(after.bookmarks).toEqual(before.bookmarks);
    expect(after.pages.map(({ links, comments, fields }) => ({ links, comments, fields }))).toEqual(
      before.pages.map(({ links, comments, fields }) => ({ links, comments, fields })),
    );
  });
});
