import { describe, expect, it } from "vitest";
import { canonLists } from "@/engines/libraw/canon-lists";
import { exifFromRaw, orientationOf, uprightExif, usesAdobeColors } from "@/engines/photos/exif";
import { join } from "@/engines/photos/hidden-data";
import { isJpegCut, readJpeg, writeJpeg } from "@/engines/photos/jpeg";
import { photoKind } from "@/engines/photos/kinds";
import { isPngCut, readPng, writePng } from "@/engines/photos/png";
import { adobeRgb, displayP3, isRgbProfile } from "@/engines/photos/profiles";
import { photoName } from "@/lib/download/names";
import { photoLabel } from "@/lib/files/check";
import { patchLibraw } from "../../scripts/patch-libraw.mjs";
import { CAMERA, DATE, testDng, testExif, testHeic, testJpg, testPng, writeTiff } from "../support/make-photo";

const text = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");
const bytes = (words: string) => Uint8Array.from(Buffer.from(words, "latin1"));

describe("telling photos apart by their content", () => {
  it.each([
    ["JPG", testJpg(), "jpg"],
    ["PNG", testPng(), "png"],
    ["HEIC", testHeic(), "heic"],
    ["DNG", testDng(), "raw"],
    ["CR3", bytes("\0\0\0\x18ftypcrx \0\0\0\x01crx isom"), "raw"],
    ["RAF", bytes("FUJIFILMCCD-RAW 0201"), "raw"],
    ["a HEIC with a shared name first", bytes("\0\0\0\x18ftypmif1\0\0\0\0mif1heic"), "heic"],
    ["AVIF", bytes("\0\0\0\x18ftypmif1\0\0\0\0mif1avif"), undefined],
    ["a video", bytes("\0\0\0\x18ftypisom\0\0\x02\0isomiso2"), undefined],
    ["a PDF", bytes("%PDF-1.7\n"), undefined],
    ["almost nothing", bytes("a"), undefined],
  ])("%s", (_, head, kind) => expect(photoKind(head.subarray(0, 64))).toBe(kind));
});

describe("hidden photo data", () => {
  it.each([true, false])("turns the note about turning to upright, and changes the sizes with it (little endian: %s)", (little) => {
    const upright = uprightExif(testExif(6, little), 64, 96);
    expect(orientationOf(testExif(6, little))).toBe(6);
    expect(orientationOf(upright)).toBe(1);
    expect(text(upright)).toContain(DATE);
    const number = (value: number) => text(Uint8Array.from(little ? [value, 0, 0, 0] : [0, 0, 0, value]));
    expect(text(upright)).toContain(number(64));
    expect(text(upright)).toContain(number(96));
  });

  it("survives data that makes no sense", () => {
    for (const broken of [bytes(""), bytes("II*\0"), bytes("hello, this is no Exif"), testExif().slice(0, 30), Uint8Array.from(testExif(), (byte, at) => (at > 20 ? 255 : byte))]) {
      expect(orientationOf(broken)).toBe(1);
      expect(usesAdobeColors(broken)).toBe(false);
      expect(() => uprightExif(broken, 1, 1)).not.toThrow();
    }
  });

  it("knows Adobe RGB from the camera's own note", () => {
    const withSpace = (value: number) => writeTiff([{ tag: 0x8769, list: [{ tag: 0xa001, short: [value] }] }]);
    expect(usesAdobeColors(withSpace(2))).toBe(true);
    expect(usesAdobeColors(withSpace(1))).toBe(false);
  });

  it("takes camera, date and place from a RAW file, without its sensor data", () => {
    const exif = exifFromRaw({ main: testDng(6) }, 96, 128)!;
    expect(text(exif)).toContain(CAMERA);
    expect(text(exif)).toContain(DATE);
    expect(orientationOf(exif)).toBe(1);
    expect(exif.length).toBeLessThan(1000);
    expect(readJpeg(writeJpeg(testJpg(), { exif })).exif).toEqual(exif);
  });

  it("finds Canon's separate lists in a CR3", () => {
    const box = (type: string, ...parts: Uint8Array[]) => {
      const inside = join(parts);
      const size = Buffer.alloc(4);
      size.writeUInt32BE(inside.length + 8);
      return join([size, bytes(type), inside]);
    };
    const own = Uint8Array.from(Buffer.from("85c0b687820f11e08111f4ce462b6a48", "hex"));
    const main = writeTiff([{ tag: 0x010f, text: CAMERA }]);
    const details = writeTiff([{ tag: 0x9003, text: DATE }]);
    const file = join([box("ftyp", bytes("crx \0\0\0\x01")), box("moov", box("uuid", own, box("CMT1", main), box("CMT2", details))), box("mdat", new Uint8Array(50))]);
    const lists = canonLists(file)!;
    const exif = exifFromRaw(lists, 10, 20)!;
    expect(text(exif)).toContain(CAMERA);
    expect(text(exif)).toContain(DATE);
    expect(canonLists(box("ftyp", bytes("crx ")))).toBeUndefined();
  });
});

describe("writing JPG and PNG around the same picture", () => {
  const exif = testExif();
  const xmp = bytes("<x:xmpmeta>hello</x:xmpmeta>");
  const profile = displayP3();

  it("puts hidden data into a JPG, reads it back, and takes it out again", () => {
    const full = writeJpeg(testJpg(), { exif, xmp, profile });
    expect(readJpeg(full)).toEqual({ exif, xmp, profile });
    const plain = writeJpeg(full, { profile });
    expect(readJpeg(plain)).toEqual({ profile });
    expect(text(plain)).not.toMatch(/Exif|xmpmeta|Zoroarks/);
    expect(writeJpeg(full, {})).toEqual(writeJpeg(testJpg(), {}));
  });

  it("does the same for a PNG", async () => {
    const full = await writePng(testPng(), { exif, xmp, profile });
    expect(await readPng(full)).toEqual({ exif, xmp, profile });
    const plain = await writePng(full, { profile });
    expect(await readPng(plain)).toEqual({ profile });
    expect(text(plain)).not.toMatch(/eXIf|xmpmeta|Zoroarks/);
    expect(await writePng(await writePng(testPng(), { exif, xmp }), {})).toEqual(testPng());
    // A profile that is already there stays, unless a new one replaces it.
    expect((await readPng(await writePng(full, {}))).profile).toEqual(profile);
  });

  it("notices when the end is missing, and ignores what a phone adds after it", () => {
    expect([isJpegCut(testJpg()), isPngCut(testPng())]).toEqual([false, false]);
    expect([isJpegCut(testJpg().slice(0, -30)), isPngCut(testPng().slice(0, -30))]).toEqual([true, true]);
    const withFilm = join([testJpg(), bytes("a short film")]);
    expect(isJpegCut(withFilm)).toBe(false);
    expect(writeJpeg(withFilm, {})).toEqual(writeJpeg(testJpg(), {}));
  });

  it("splits a profile that is too long for one part of a JPG", () => {
    const long = join([profile, new Uint8Array(150_000).fill(7)]);
    expect(readJpeg(writeJpeg(testJpg(), { profile: long })).profile).toEqual(long);
  });

  it("writes color profiles for red, green and blue", () => {
    for (const made of [displayP3(), adobeRgb()]) {
      expect(isRgbProfile(made)).toBe(true);
      expect(new DataView(made.buffer).getUint32(0)).toBe(made.length);
    }
  });
});

describe("photo names", () => {
  it.each([
    ["IMG_1.CR3", "jpg", "IMG_1.jpg"],
    ["IMG_1.HEIC", "png", "IMG_1.png"],
    ["IMG_1.JPG", "png", "IMG_1.png"],
    ["IMG_1.JPG", "jpg", "IMG_1-converted.jpg"],
    ["IMG_1.jpeg", "jpg", "IMG_1-converted.jpg"],
    ["scan.v2.png", "png", "scan.v2-converted.png"],
  ] as const)("%s to %s is %s", (name, format, result) => expect(photoName(name, format)).toBe(result));

  it("shows the ending of a RAW file as its type", () => {
    expect(photoLabel("raw", "IMG_1.cr3")).toBe("CR3");
    expect(photoLabel("raw", "no ending")).toBe("RAW");
    expect(photoLabel("heic", "wrong.jpg")).toBe("HEIC");
  });
});

it("refuses to patch a LibRaw it does not know", () => expect(() => patchLibraw("something new")).toThrow("differs"));
