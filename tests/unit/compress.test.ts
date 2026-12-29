import { describe, expect, it } from "vitest";
import { compressPdf } from "@/engines/compress";
import type { CompressLevel } from "@/engines/mupdf/shrink-pictures";
import { describePdf, lockPdf, mupdf } from "../support/engines";
import { richPdf } from "../support/make-pdf";

const [WIDTH, HEIGHT] = [1400, 1000];

/** Dots that change softly with some noise, like a photo. */
function photo(channels: number) {
  const dots = new Uint8Array(WIDTH * HEIGHT * channels);
  let noise = 1;
  for (let at = 0; at < dots.length; at++) {
    noise = (noise * 48271) % 2147483647;
    const x = Math.floor(at / channels) % WIDTH;
    dots[at] = 60 + (x / WIDTH) * 120 + (at % channels) * 20 + (noise % 24);
  }
  return dots;
}

/** One page of 7 by 5 inches, filled by a photo of 200 dots per inch. */
function photoPdf(space: "DeviceRGB" | "DeviceGray" | "DeviceCMYK", { bits = 8 } = {}) {
  const document = new mupdf.PDFDocument();
  const channels = { DeviceRGB: 3, DeviceGray: 1, DeviceCMYK: 4 }[space];
  const data = bits === 1 ? photo(1).slice(0, (WIDTH / 8) * HEIGHT) : photo(channels);
  const about = { Type: "XObject", Subtype: "Image", Width: WIDTH, Height: HEIGHT, BitsPerComponent: bits, ColorSpace: document.newName(bits === 1 ? "DeviceGray" : space) };
  const picture = document.addStream(data, { ...about, Type: document.newName("XObject"), Subtype: document.newName("Image") });
  const resources = document.addObject({ XObject: { P: picture } });
  document.insertPage(-1, document.addPage([0, 0, 504, 360], 0, resources, "q 504 0 0 360 0 0 cm /P Do Q"));
  return document.saveToBuffer("compress,compress-images").asUint8Array().slice();
}

const compress = (data: Uint8Array, level: CompressLevel, password?: string) => compressPdf(mupdf, { data, password }, level, () => {}).bytes;

function draw(bytes: Uint8Array) {
  const page = mupdf.Document.openDocument(bytes, "application/pdf").loadPage(0);
  return page.toPixmap(mupdf.Matrix.scale(0.5, 0.5), mupdf.ColorSpace.DeviceRGB, false).getPixels().slice();
}
function difference(before: Uint8Array, after: Uint8Array) {
  const [a, b] = [draw(before), draw(after)];
  expect(b.length).toBe(a.length);
  return a.reduce((total, value, at) => total + Math.abs(value - b[at]!), 0) / a.length;
}

describe("compress", () => {
  it.each(["DeviceRGB", "DeviceGray"] as const)("makes a %s photo smaller with each level, and keeps its look", (space) => {
    const original = photoPdf(space);
    const sizes = (["low", "medium", "high"] as const).map((level) => {
      const result = compress(original, level);
      expect(difference(original, result)).toBeLessThan(4);
      return result.length;
    });
    expect(sizes[0]).toBeLessThan(original.length * 0.7);
    expect(sizes[1]).toBeLessThan(sizes[0]!);
    expect(sizes[2]).toBeLessThan(sizes[1]!);
  });

  it("keeps the colors of a photo for print", () => {
    const original = photoPdf("DeviceCMYK");
    const result = compress(original, "high");
    expect(result.length).toBeLessThan(original.length * 0.7);
    expect(difference(original, result)).toBeLessThan(4);
  });

  it("leaves black and white scans alone", () => {
    const original = photoPdf("DeviceGray", { bits: 1 });
    expect(() => compress(original, "high")).toThrow(expect.objectContaining({ code: "not-smaller" }));
  });

  it("says so when a file cannot get smaller", () => {
    const small = compress(photoPdf("DeviceRGB"), "high");
    expect(() => compress(small, "high")).toThrow(expect.objectContaining({ code: "not-smaller" }));
  });

  it("keeps text, links, comments, bookmarks and form fields", () => {
    const original = richPdf({ label: "A", value: "Ann" });
    // Room to save something, so that the result is offered.
    const roomy = Uint8Array.from(Buffer.concat([original, Buffer.alloc(20_000, "%\n")]));
    expect(describePdf(compress(roomy, "medium"))).toEqual({ ...describePdf(original), repaired: false });
  });

  it("opens a locked file and saves it without the password", () => {
    const locked = lockPdf(photoPdf("DeviceRGB"), "right");
    expect(describePdf(compress(locked, "medium", "right")).locked).toBe(false);
    expect(() => compress(locked, "medium", "wrong")).toThrow(expect.objectContaining({ code: "wrong-password" }));
  });
});
