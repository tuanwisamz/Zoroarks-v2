import { readFileSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { mupdf } from "./engines";

/** Small test photos: red on the left, green on the right. */
export const RED = [200, 40, 50] as const;
export const GREEN = [30, 170, 80] as const;
export const CAMERA = "Zoroarks Test Camera";
export const DATE = "2026:01:02 03:04:05";

type Value = { tag: number } & ({ text: string } | { short: number[] } | { long: number[] } | { byte: number[] } | { ratio: number[] } | { signed: number[] } | { list: Value[] });

/** Writes TIFF lists by hand. Exif data and DNG files both use them. "tail" is put at the very end. */
export function writeTiff(values: Value[], tail: Uint8Array = new Uint8Array(), little = true): Uint8Array<ArrayBuffer> {
  const chunks: { at: number; data: Buffer }[] = [];
  let end = 8;
  const claim = (size: number) => {
    const at = end;
    end += size + (size % 2);
    return at;
  };
  const u16 = (list: number[]) => Buffer.concat(list.map((n) => (little ? Buffer.of(n & 255, n >> 8) : Buffer.of(n >> 8, n & 255))));
  const u32 = (list: number[]) =>
    Buffer.concat(
      list.map((n) => {
        const four = Buffer.alloc(4);
        if (little) four.writeInt32LE(n | 0);
        else four.writeInt32BE(n | 0);
        return four;
      }),
    );
  const fractions = (list: number[]) => u32(list.flatMap((n) => [Math.round(n * 10000), 10000]));
  const tailLinks: number[] = [];

  const writeList = (list: Value[]): number => {
    const start = claim(2 + list.length * 12 + 4);
    const parts = [u16([list.length])];
    for (const value of list.toSorted((a, b) => a.tag - b.tag)) {
      const [type, count, data] =
        "text" in value
          ? [2, value.text.length + 1, Buffer.from(`${value.text}\0`, "latin1")]
          : "short" in value
            ? [3, value.short.length, u16(value.short)]
            : "long" in value
              ? [4, value.long.length, u32(value.long)]
              : "byte" in value
                ? [1, value.byte.length, Buffer.from(value.byte)]
                : "ratio" in value
                  ? [5, value.ratio.length, fractions(value.ratio)]
                  : "signed" in value
                    ? [10, value.signed.length, fractions(value.signed)]
                    : [4, 1, u32([writeList(value.list)])];
      // The place of the picture is known only once everything else is written.
      if (value.tag === 273) tailLinks.push(start + 2 + (parts.length - 1) * 12 + 8);
      let inside: Buffer = data;
      if (data.length > 4) {
        const at = claim(data.length);
        chunks.push({ at, data });
        inside = u32([at]);
      }
      parts.push(Buffer.concat([u16([value.tag, type]), u32([count]), inside, Buffer.alloc(4 - inside.length)]));
    }
    parts.push(Buffer.alloc(4));
    chunks.push({ at: start, data: Buffer.concat(parts) });
    return start;
  };

  const first = writeList(values);
  const out = Buffer.alloc(end + tail.length);
  out.write(little ? "II*\0" : "MM\0*", 0, "latin1");
  u32([first]).copy(out, 4);
  for (const { at, data } of chunks) data.copy(out, at);
  for (const at of tailLinks) u32([end]).copy(out, at);
  out.set(tail, end);
  return Uint8Array.from(out);
}

const details = [
  { tag: 0x9003, text: DATE },
  { tag: 0xa002, long: [96] },
  { tag: 0xa003, long: [64] },
];
const place = [
  { tag: 1, text: "N" },
  { tag: 2, ratio: [1, 2, 3] },
];

export const testExif = (orientation = 1, little = true) =>
  writeTiff(
    [
      { tag: 0x010f, text: CAMERA },
      { tag: 0x0112, short: [orientation] },
      { tag: 0x8769, list: details },
      { tag: 0x8825, list: place },
    ],
    undefined,
    little,
  );

const big = (value: number) => Buffer.of(value >>> 24, (value >> 16) & 255, (value >> 8) & 255, value & 255);

const joinBytes = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => Uint8Array.from(Buffer.concat(parts));

function pngChunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  return Buffer.concat([big(data.length), body, big(crc32(body))]);
}

export interface PhotoOptions {
  width?: number;
  height?: number;
  exif?: Uint8Array;
  /** The green half becomes see-through. */
  seeThrough?: boolean;
  /** Dots that cannot be packed, for a large file. */
  noise?: boolean;
}

export function testPng({ width = 96, height = 64, exif, seeThrough = false, noise = false }: PhotoOptions = {}): Uint8Array<ArrayBuffer> {
  const row = Buffer.concat([
    Buffer.of(0),
    ...Array.from({ length: width }, (_, x) => Buffer.of(...(x < width / 2 ? [...RED, 255] : [...GREEN, seeThrough ? 0 : 255]))),
  ]);
  return joinBytes(
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
    pngChunk("IHDR", Buffer.concat([big(width), big(height), Buffer.of(8, 6, 0, 0, 0)])),
    ...(exif ? [pngChunk("eXIf", exif)] : []),
    pngChunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: height }, () => (noise ? Buffer.concat([Buffer.of(0), randomBytes(width * 4)]) : row))))),
    pngChunk("IEND", new Uint8Array()),
  );
}

export function testJpg({ width = 96, height = 64, exif }: PhotoOptions = {}): Uint8Array<ArrayBuffer> {
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, width, height], false);
  const dots = pixmap.getPixels();
  for (let at = 0; at < dots.length; at += 3) dots.set((at / 3) % width < width / 2 ? RED : GREEN, at);
  const jpg = pixmap.asJPEG(95, false);
  if (!exif) return jpg.slice() as Uint8Array<ArrayBuffer>;
  const size = exif.length + 8;
  return joinBytes(jpg.subarray(0, 2), Buffer.of(0xff, 0xe1, size >> 8, size & 255), Buffer.from("Exif\0\0", "latin1"), exif, jpg.subarray(2));
}

/** A RAW photo without a camera picture, so it has to be developed. */
export function testDng(orientation = 1): Uint8Array<ArrayBuffer> {
  const [width, height] = [128, 96];
  const dots = new Uint8Array(width * height * 2);
  const view = new DataView(dots.buffer);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // The sensor sees red, green and blue in turns: RG in one row, GB in the next.
      const color = (y % 2) + (x % 2);
      const value = x < width / 2 ? [50000, 6000, 6000][color] : [6000, 50000, 6000][color];
      view.setUint16((y * width + x) * 2, value ?? 0, true);
    }
  }
  return writeTiff(
    [
      { tag: 254, long: [0] },
      { tag: 256, long: [width] },
      { tag: 257, long: [height] },
      { tag: 258, short: [16] },
      { tag: 259, short: [1] },
      { tag: 262, short: [32803] },
      { tag: 271, text: CAMERA },
      { tag: 272, text: CAMERA },
      { tag: 273, long: [0] },
      { tag: 274, short: [orientation] },
      { tag: 277, short: [1] },
      { tag: 278, long: [height] },
      { tag: 279, long: [dots.length] },
      { tag: 284, short: [1] },
      { tag: 33421, short: [2, 2] },
      { tag: 33422, byte: [0, 1, 1, 2] },
      { tag: 0x8769, list: details },
      { tag: 0x8825, list: place },
      { tag: 50706, byte: [1, 4, 0, 0] },
      { tag: 50708, text: CAMERA },
      { tag: 50717, long: [65535] },
      // Colors as in sRGB, so no camera look gets in the way.
      { tag: 50721, signed: [3.2406, -1.5372, -0.4986, -0.9689, 1.8758, 0.0415, 0.0557, -0.204, 1.057] },
      { tag: 50728, ratio: [1, 1, 1] },
      { tag: 50778, short: [21] },
    ],
    dots,
  );
}

export const testHeic = () => Uint8Array.from(readFileSync(path.join(import.meta.dirname, "photos", "tiny.heic")));
