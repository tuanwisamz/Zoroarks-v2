import { bytesOf, join } from "./hidden-data";

/*
 * Some photos name their colors without holding a color profile. These are the two
 * that phones and cameras use, written as small standard profiles.
 */

type Three = [number, number, number];

const fixed = (values: number[]) => {
  const data = new Uint8Array(values.length * 4);
  values.forEach((value, index) => new DataView(data.buffer).setInt32(index * 4, Math.round(value * 65536)));
  return data;
};
const long = (...values: number[]) => {
  const data = new Uint8Array(values.length * 4);
  values.forEach((value, index) => new DataView(data.buffer).setUint32(index * 4, value));
  return data;
};
const position = (values: Three) => join([bytesOf("XYZ \0\0\0\0"), fixed(values)]);
const PAPER_WHITE: Three = [0.9642, 1, 0.8249];

function profile(name: string, colors: [Three, Three, Three], curve: Uint8Array): Uint8Array {
  const description = join([bytesOf("desc\0\0\0\0"), long(name.length + 1), bytesOf(`${name}\0`), new Uint8Array(78)]);
  const tags: [string, Uint8Array][] = [
    ["desc", description],
    ["cprt", bytesOf("text\0\0\0\0Public domain\0")],
    ["wtpt", position(PAPER_WHITE)],
    ["rXYZ", position(colors[0])],
    ["gXYZ", position(colors[1])],
    ["bXYZ", position(colors[2])],
    ["rTRC", curve],
    ["gTRC", curve],
    ["bTRC", curve],
  ];
  const list: Uint8Array[] = [long(tags.length)];
  const blocks: Uint8Array[] = [];
  let at = 128 + 4 + tags.length * 12;
  for (const [tag, data] of tags) {
    const padded = join([data, new Uint8Array((4 - (data.length % 4)) % 4)]);
    list.push(bytesOf(tag), long(at, data.length));
    blocks.push(padded);
    at += padded.length;
  }
  const head = join([
    long(at, 0, 0x02100000),
    bytesOf("mntrRGB XYZ "),
    // Date: 1 January 2026
    Uint8Array.of(0x07, 0xea, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0),
    bytesOf("acsp"),
    new Uint8Array(28),
    fixed(PAPER_WHITE),
    new Uint8Array(48),
  ]);
  return join([head, ...list, ...blocks]);
}

const curveOf = (values: number[]) => {
  const data = new Uint8Array(values.length * 2);
  values.forEach((value, index) => new DataView(data.buffer).setUint16(index * 2, value));
  return join([bytesOf("curv\0\0\0\0"), long(values.length), data]);
};
const STEPS = 1024;
const standardCurve = () =>
  curveOf(
    Array.from({ length: STEPS }, (_, index) => {
      const value = index / (STEPS - 1);
      return Math.round(65535 * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
    }),
  );

/** The colors of iPhones and other new phones. */
export const displayP3 = () =>
  profile(
    "Display P3",
    [
      [0.51512, 0.2412, -0.00105],
      [0.29198, 0.69225, 0.04189],
      [0.1571, 0.06657, 0.78407],
    ],
    standardCurve(),
  );

/** The wide color setting of many cameras. Its curve is a single number: 2.2. */
export const adobeRgb = () =>
  profile(
    "Compatible with Adobe RGB (1998)",
    [
      [0.60974, 0.31111, 0.01947],
      [0.20528, 0.62567, 0.06087],
      [0.14919, 0.06322, 0.74457],
    ],
    curveOf([0x0233]),
  );

/** Only profiles for red, green and blue fit a new JPG or PNG. */
export const isRgbProfile = (profile: Uint8Array) => String.fromCharCode(...profile.subarray(16, 20)) === "RGB ";
