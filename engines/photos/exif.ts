/*
 * Hidden photo data (Exif) is a small TIFF file: lists of numbered entries.
 * This reads the lists, changes single values in place, and writes new ones.
 */

export type Bytes = Uint8Array<ArrayBuffer>;

const ORIENTATION = 0x0112;
const EXIF_LIST = 0x8769;
const GPS_LIST = 0x8825;
const MAKER_NOTE = 0x927c;
const OTHER_LIST = 0xa005;
const COLOR_SPACE = 0xa001;
const WIDTH = 0xa002;
const HEIGHT = 0xa003;

const SHORT = 3;
const LONG = 4;
/** Bytes for one value of each type. */
const TYPE_SIZE = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8, 4];
const MOST_ENTRIES = 1000;

interface Entry {
  tag: number;
  type: number;
  count: number;
  /** Where the value itself starts. */
  at: number;
}

class Tiff {
  readonly view: DataView;
  readonly little: boolean;

  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.little = this.view.getUint16(0) === 0x4949;
    if (!this.little && this.view.getUint16(0) !== 0x4d4d) throw new Error("not Exif");
  }
  // Hidden data can be damaged while the photo is fine, so reading past the end gives zero.
  short = (at: number) => (at + 2 <= this.bytes.length ? this.view.getUint16(at, this.little) : 0);
  long = (at: number) => (at + 4 <= this.bytes.length ? this.view.getUint32(at, this.little) : 0);

  first = () => this.list(this.long(4));

  list(start: number): Map<number, Entry> {
    const found = new Map<number, Entry>();
    if (start < 8 || start + 2 > this.bytes.length) return found;
    const count = Math.min(this.short(start), MOST_ENTRIES);
    for (let index = 0; index < count; index++) {
      const entry = start + 2 + index * 12;
      if (entry + 12 > this.bytes.length) break;
      const [tag, type, amount] = [this.short(entry), this.short(entry + 2), this.long(entry + 4)];
      const size = (TYPE_SIZE[type] ?? 0) * amount;
      const at = size <= 4 ? entry + 8 : this.long(entry + 8);
      if (size > 0 && at + size <= this.bytes.length) found.set(tag, { tag, type, count: amount, at });
    }
    return found;
  }

  inside = (list: Map<number, Entry>, tag: number) => {
    const link = list.get(tag);
    return link ? this.list(this.long(link.at)) : new Map<number, Entry>();
  };

  number(entry: Entry | undefined): number | undefined {
    return entry && (entry.type === SHORT ? this.short(entry.at) : entry.type === LONG ? this.long(entry.at) : undefined);
  }

  set(entry: Entry | undefined, value: number) {
    if (entry?.type === SHORT) this.view.setUint16(entry.at, value, this.little);
    else if (entry?.type === LONG) this.view.setUint32(entry.at, value, this.little);
  }
}

function open(bytes: Uint8Array): Tiff | undefined {
  try {
    return new Tiff(bytes);
  } catch {
    return undefined;
  }
}

/** How the camera was held, from 1 (upright) to 8. */
export function orientationOf(exif: Uint8Array): number {
  const tiff = open(exif);
  const value = tiff?.number(tiff.first().get(ORIENTATION)) ?? 1;
  return value >= 1 && value <= 8 ? value : 1;
}

/** Cameras can use the wider Adobe RGB colors, and often say so only here. */
export function usesAdobeColors(exif: Uint8Array): boolean {
  const tiff = open(exif);
  if (!tiff) return false;
  const details = tiff.inside(tiff.first(), EXIF_LIST);
  const space = tiff.number(details.get(COLOR_SPACE));
  if (space === 2) return true;
  if (space !== 0xffff) return false;
  const index = tiff.inside(details, OTHER_LIST).get(1);
  return !!index && String.fromCharCode(...tiff.bytes.subarray(index.at, index.at + 3)) === "R03";
}

/**
 * The same data for a photo whose dots are already upright: it must not be turned
 * a second time. The small preview inside is dropped, because it may still lie on its side.
 */
export function uprightExif(exif: Uint8Array, width: number, height: number): Bytes {
  const copy = exif.slice() as Bytes;
  const tiff = open(copy);
  if (!tiff) return copy;
  const start = tiff.long(4);
  const list = tiff.first();
  tiff.set(list.get(ORIENTATION), 1);
  const details = tiff.inside(list, EXIF_LIST);
  tiff.set(details.get(WIDTH), width);
  tiff.set(details.get(HEIGHT), height);
  const link = start + 2 + tiff.short(start) * 12;
  if (start >= 8 && link + 4 <= copy.length) tiff.view.setUint32(link, 0, tiff.little);
  return copy;
}

interface Value {
  tag: number;
  type: number;
  count: number;
  data: Uint8Array;
}

function writeList(values: Value[], start: number, little: boolean): Uint8Array {
  const sorted = values.toSorted((a, b) => a.tag - b.tag);
  let far = 2 + sorted.length * 12 + 4;
  const size = sorted.reduce((total, { data }) => total + (data.length > 4 ? data.length + (data.length % 2) : 0), far);
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  view.setUint16(0, sorted.length, little);
  sorted.forEach(({ tag, type, count, data }, index) => {
    const at = 2 + index * 12;
    view.setUint16(at, tag, little);
    view.setUint16(at + 2, type, little);
    view.setUint32(at + 4, count, little);
    if (data.length <= 4) out.set(data, at + 8);
    else {
      view.setUint32(at + 8, start + far, little);
      out.set(data, far);
      far += data.length + (data.length % 2);
    }
  });
  return out;
}

/** What to take from the main list of a RAW file. The rest describes how its sensor data is stored. */
const ABOUT_THE_PHOTO = new Set([0x010e, 0x010f, 0x0110, 0x011a, 0x011b, 0x0128, 0x0131, 0x0132, 0x013b, 0x4746, 0x4749, 0x8298]);
/** Notes of the camera maker point at places in the old file, so they cannot move. */
const CANNOT_MOVE = new Set([MAKER_NOTE, OTHER_LIST, WIDTH, HEIGHT]);

export interface RawParts {
  main: Uint8Array;
  /** Canon keeps these lists in separate places. Other makers link to them from the main list. */
  details?: Uint8Array;
  gps?: Uint8Array;
}

/** Writes fresh Exif data from the lists in a RAW file, or nothing if there are none. */
export function exifFromRaw(parts: RawParts, width: number, height: number): Bytes | undefined {
  const main = open(parts.main);
  if (!main) return undefined;
  const { little } = main;
  const take = (tiff: Tiff, list: Map<number, Entry>, wanted: (tag: number) => boolean): Value[] =>
    // Values of several bytes are copied as they are, so all lists must use the same byte order.
    tiff.little !== little
      ? []
      : [...list.values()]
          .filter(({ tag }) => wanted(tag))
          .map(({ tag, type, count, at }) => ({ tag, type, count, data: tiff.bytes.slice(at, at + (TYPE_SIZE[type] ?? 0) * count) }));
  const separate = (bytes: Uint8Array | undefined, tag: number) => {
    const tiff = bytes ? open(bytes) : undefined;
    return tiff ? { tiff, list: tiff.first() } : { tiff: main, list: main.inside(main.first(), tag) };
  };
  const number = (tag: number, value: number): Value => {
    const data = new Uint8Array(4);
    new DataView(data.buffer).setUint32(0, value, little);
    return { tag, type: LONG, count: 1, data };
  };

  const about = take(main, main.first(), (tag) => ABOUT_THE_PHOTO.has(tag));
  const detailsFrom = separate(parts.details, EXIF_LIST);
  const details = take(detailsFrom.tiff, detailsFrom.list, (tag) => !CANNOT_MOVE.has(tag));
  const gpsFrom = separate(parts.gps, GPS_LIST);
  const gps = take(gpsFrom.tiff, gpsFrom.list, () => true);
  if (about.length + details.length === 0) return undefined;
  details.push(number(WIDTH, width), number(HEIGHT, height));

  const lists: [number, Value[]][] = [[EXIF_LIST, details]];
  if (gps.length > 0) lists.push([GPS_LIST, gps]);
  const start = 8;
  // The main list grows by one entry for each link, and each link fits inside its entry.
  let next = start + writeList([...about, ...lists.map(([tag]) => number(tag, 0))], start, little).length;
  const written: Uint8Array[] = [];
  const links = lists.map(([tag, values]) => {
    const list = writeList(values, next, little);
    written.push(list);
    const link = number(tag, next);
    next += list.length;
    return link;
  });
  const out = new Uint8Array(next);
  const view = new DataView(out.buffer);
  view.setUint16(0, little ? 0x4949 : 0x4d4d);
  view.setUint16(2, 42, little);
  view.setUint32(4, start, little);
  let at = start;
  for (const list of [writeList([...about, ...links], start, little), ...written]) {
    out.set(list, at);
    at += list.length;
  }
  return out;
}
