import { describe, expect, it } from "vitest";
import { bytesSource } from "@/engines/byte-source";
import { inspectForRepair, repairPdf } from "@/engines/repair";
import { describePdf, lockPdf, mupdf } from "../support/engines";
import { plainPdf, richPdf } from "../support/make-pdf";

const healthy = plainPdf({ pages: 6, label: "P" });
const all = Array.from({ length: 6 }, (_, page) => `P page ${page + 1}`);
/** Latin1 keeps every byte as one letter, so files can be changed like text. */
const asText = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");
const change = (edit: (text: string) => string, from = healthy) => Uint8Array.from(Buffer.from(edit(asText(from)), "latin1"));
const repair = (data: Uint8Array, password?: string) => repairPdf(mupdf, { data, password }, () => {});
const texts = (bytes: Uint8Array) => describePdf(bytes).pages.map(({ text }) => text);

describe("repair", () => {
  it.each<[string, (text: string) => string]>([
    ["the table of contents is missing", (text) => text.slice(0, text.lastIndexOf("xref\n0"))],
    ["the table of contents points to the wrong places", (text) => text.replace(/^\d{10} 00000 n/gm, "0000000099 00000 n")],
    ["the last line is gone", (text) => text.replace(/startxref[^]*$/, "")],
    ["there is something else before the start", (text) => `HTTP/1.1 200 OK\r\n\r\n${text}`],
    ["there is something else after the end", (text) => `${text}<html>${"junk ".repeat(500)}</html>`],
    ["the header is gone", (text) => text.replace("%PDF-1.7\n", "")],
    ["the first 40 letters were overwritten", (text) => "\0".repeat(40) + text.slice(40)],
    ["the lengths are wrong", (text) => text.replace(/\/Length \d+/g, "/Length 5")],
    ["the list of pages is broken", (text) => text.replace(/\/Type \/Pages/g, "/Type /Xxxxx").replace(/\/Kids \[[^\]]*\]/, "/Kids [ 99 0 R ]")],
  ])("brings back every page when %s", (_, damage) => {
    const result = repair(change(damage));
    expect(texts(result.bytes)).toEqual(all);
    expect(describePdf(result.bytes).repaired).toBe(false);
    expect(result).toMatchObject({ pages: 6, damaged: true, emptyPages: 0 });
  });

  it("brings back the pages that are left when the end is cut off", () => {
    const result = repair(change((text) => text.slice(0, Math.round(text.length * 0.6))));
    expect(result.damaged).toBe(true);
    expect(texts(result.bytes).filter(Boolean).length).toBeGreaterThan(1);
    expect(texts(result.bytes).filter(Boolean).every((text) => all.includes(text))).toBe(true);
  });

  it("gives a clean copy of a healthy file, with everything in it", () => {
    const rich = richPdf({ label: "A", value: "Ann" });
    const result = repair(rich);
    expect(result).toMatchObject({ pages: 3, damaged: false, emptyPages: 0 });
    expect(describePdf(result.bytes)).toEqual(describePdf(rich));
  });

  it("gives up on a file without pages", () => {
    for (const hopeless of ["%PDF-1.7\n" + "nothing here ".repeat(100), "%PDF-1.7\n1 0 obj\n<< /A 1 >>\nendobj\n"]) {
      expect(() => repair(change(() => hopeless))).toThrow(expect.objectContaining({ code: "beyond-repair" }));
    }
  });

  it("opens a locked file with its password only", () => {
    const locked = lockPdf(healthy, "right");
    const result = repair(locked, "right");
    expect(texts(result.bytes)).toEqual(all);
    expect(describePdf(result.bytes).locked).toBe(false);
    expect(() => repair(locked, "wrong")).toThrow(expect.objectContaining({ code: "wrong-password" }));
  });
});

describe("checking a file for repair", () => {
  const inspect = (bytes: Uint8Array) => inspectForRepair(mupdf, bytesSource(bytes));

  it("welcomes damaged files", () => {
    expect(inspect(healthy)).toEqual({ locked: false, pages: 6, repaired: false });
    expect(inspect(change((text) => text.replace("%PDF-1.7\n", "")))).toMatchObject({ pages: 0, repaired: true });
    expect(inspect(change((text) => text.slice(0, 700))).repaired).toBe(true);
  });

  it("still refuses files that are no PDF, and empty ones", () => {
    expect(() => inspect(change(() => "Only text"))).toThrow(expect.objectContaining({ code: "not-pdf" }));
    expect(() => inspect(new Uint8Array())).toThrow(expect.objectContaining({ code: "empty-file" }));
  });
});
