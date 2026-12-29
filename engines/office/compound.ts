import { JobError } from "../errors";

/**
 * Older Office files, and all Office files with a password, are "compound files":
 * a small file system with named streams inside one file. This reads those streams.
 */
export interface CompoundFile {
  has(name: string): boolean;
  /** The bytes of a stream. Fails when there is none with this name. */
  read(name: string): Uint8Array<ArrayBuffer>;
}

const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
/** Larger numbers mark free, last and special blocks. */
const LAST_BLOCK = 0xfffffffa;
const ENTRY_BYTES = 128;
const STREAM = 2;
const ROOT = 5;

export const isCompound = (bytes: Uint8Array) => SIGNATURE.every((value, at) => bytes[at] === value);

export function openCompound(bytes: Uint8Array): CompoundFile {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const damaged = () => new JobError("damaged-office");
  const number = (at: number) => {
    if (at < 0 || at + 4 > bytes.length) throw damaged();
    return view.getUint32(at, true);
  };
  if (bytes.length < 512) throw damaged();
  const blockSize = 1 << view.getUint16(30, true);
  const smallSize = 1 << view.getUint16(32, true);
  if (blockSize < 512 || blockSize > 4096 || smallSize !== 64) throw damaged();
  const placeOf = (block: number) => (block + 1) * blockSize;

  // The table that says which block follows which one. The first 109 parts of it are listed in the header.
  const tableBlocks: number[] = [];
  for (let at = 76; at < 512; at += 4) if (number(at) < LAST_BLOCK) tableBlocks.push(number(at));
  const listed = blockSize / 4 - 1;
  for (let block = number(68), left = number(72); block < LAST_BLOCK && left > 0; left--) {
    for (let index = 0; index < listed; index++) if (number(placeOf(block) + 4 * index) < LAST_BLOCK) tableBlocks.push(number(placeOf(block) + 4 * index));
    block = number(placeOf(block) + 4 * listed);
  }
  const perBlock = blockSize / 4;
  const after = (block: number) => {
    const table = tableBlocks[Math.floor(block / perBlock)];
    if (table === undefined) throw damaged();
    return number(placeOf(table) + 4 * (block % perBlock));
  };

  const follow = (first: number, next: (block: number) => number) => {
    const chain: number[] = [];
    const most = bytes.length / smallSize;
    for (let block = first; block < LAST_BLOCK; block = next(block)) {
      // A damaged file can point back to itself.
      if (chain.push(block) > most) throw damaged();
    }
    return chain;
  };
  const join = (source: Uint8Array, places: number[], size: number, length: number) => {
    const joined = new Uint8Array(Math.min(length, places.length * size));
    places.forEach((place, index) => {
      const at = index * size;
      if (at < joined.length) joined.set(source.subarray(place, place + Math.min(size, joined.length - at)), at);
    });
    return joined;
  };
  const readBlocks = (first: number, length = Infinity) => join(bytes, follow(first, after).map(placeOf), blockSize, length);

  const entries = readBlocks(number(48));
  const list = new DataView(entries.buffer);
  const placeIn = (at: number) => ({ first: list.getUint32(at + 116, true), size: list.getUint32(at + 120, true) });
  if (entries.length < ENTRY_BYTES || entries[66] !== ROOT) throw damaged();
  const small = placeIn(0);
  const streams = new Map<string, { first: number; size: number }>();
  // Attached files sit in folders of their own, so only look at what lies on top.
  const waiting = [list.getUint32(76, true)];
  const seen = new Set<number>();
  for (let entry = waiting.pop(); entry !== undefined; entry = waiting.pop()) {
    const at = entry * ENTRY_BYTES;
    if (at + ENTRY_BYTES > entries.length || seen.has(entry)) continue;
    seen.add(entry);
    waiting.push(list.getUint32(at + 68, true), list.getUint32(at + 72, true));
    if (entries[at + 66] !== STREAM) continue;
    const letters = Math.min(31, Math.max(0, list.getUint16(at + 64, true) / 2 - 1));
    streams.set(String.fromCharCode(...Array.from({ length: letters }, (_, index) => list.getUint16(at + 2 * index, true))), placeIn(at));
  }

  const smallLimit = number(56);
  // Read only when a small stream is asked for.
  let smallBytes: Uint8Array | undefined;
  let smallTable: DataView | undefined;
  return {
    has: (name) => streams.has(name),
    read(name) {
      const stream = streams.get(name);
      if (!stream) throw damaged();
      const { first, size } = stream;
      if (size === 0) return new Uint8Array(0);
      let found: Uint8Array<ArrayBuffer>;
      if (size >= smallLimit) found = readBlocks(first, size);
      else {
        smallBytes ??= readBlocks(small.first, small.size);
        smallTable ??= new DataView(readBlocks(number(60)).buffer);
        const table = smallTable;
        const next = (block: number) => {
          if (4 * block + 4 > table.byteLength) throw damaged();
          return table.getUint32(4 * block, true);
        };
        found = join(smallBytes, follow(first, next).map((block) => block * smallSize), smallSize, size);
      }
      if (found.length < size) throw damaged();
      return found;
    },
  };
}
