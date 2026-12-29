import type { RawParts } from "../photos/exif";

/** Canon's own box inside a CR3 file. */
const CANON_BOX = "85c0b687820f11e08111f4ce462b6a48";

interface Box {
  type: string;
  start: number;
  end: number;
}

function boxes(bytes: Uint8Array, from: number, to: number): Box[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const found: Box[] = [];
  for (let at = from; at + 8 <= to; ) {
    let size = view.getUint32(at);
    let head = 8;
    if (size === 1 && at + 16 <= to) {
      size = Number(view.getBigUint64(at + 8));
      head = 16;
    }
    if (size === 0) size = to - at;
    if (size < head) break;
    found.push({ type: String.fromCharCode(...bytes.subarray(at + 4, at + 8)), start: at + head, end: Math.min(to, at + size) });
    at += size;
  }
  return found;
}

/** Finds the date, camera settings and location in a CR3 file, where Canon keeps them as separate lists. */
export function canonLists(bytes: Uint8Array): RawParts | undefined {
  const movie = boxes(bytes, 0, bytes.length).find(({ type }) => type === "moov");
  const own = movie && boxes(bytes, movie.start, movie.end).find(({ type, start }) => type === "uuid" && toHex(bytes.subarray(start, start + 16)) === CANON_BOX);
  if (!own) return undefined;
  const lists = new Map(boxes(bytes, own.start + 16, own.end).map(({ type, start, end }) => [type, bytes.subarray(start, end)]));
  const main = lists.get("CMT1");
  return main && { main, details: lists.get("CMT2"), gps: lists.get("CMT4") };
}

const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
