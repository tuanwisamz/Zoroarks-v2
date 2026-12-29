import type { Bytes } from "./exif";
import { bytesOf, join, startsWith, type HiddenData } from "./hidden-data";

const SIGNATURE_LENGTH = 8;
const XMP = "XML:com.adobe.xmp\0";
/** Parts that say something about the photo or its owner, and are not needed to show it. */
const PRIVATE = new Set(["eXIf", "iTXt", "tEXt", "zTXt", "tIME"]);
/** These say how colors look. A color profile replaces them. */
const COLORS = new Set(["iCCP", "sRGB", "gAMA", "cHRM", "cICP"]);

interface Chunk {
  type: string;
  data: Uint8Array;
}

function split(bytes: Uint8Array): Chunk[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: Chunk[] = [];
  for (let at = SIGNATURE_LENGTH; at + 12 <= bytes.length; ) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    chunks.push({ type, data: bytes.subarray(at + 8, at + 8 + length) });
    if (type === "IEND") break;
    at += 12 + length;
  }
  return chunks;
}

const checksums = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});
function checksum(bytes: Uint8Array): number {
  let value = 0xffffffff;
  for (const byte of bytes) value = (checksums[(value ^ byte) & 0xff] ?? 0) ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Bytes {
  const named = join([bytesOf(type), data]);
  const [length, sum] = [new Uint8Array(4), new Uint8Array(4)];
  new DataView(length.buffer).setUint32(0, data.length);
  new DataView(sum.buffer).setUint32(0, checksum(named));
  return join([length, named, sum]);
}

const through = async (data: Uint8Array, stream: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([data as Bytes]).stream().pipeThrough(stream)).arrayBuffer());

/** A copy that was interrupted. Browsers may still show the part that arrived. */
export const isPngCut = (bytes: Uint8Array) => split(bytes).at(-1)?.type !== "IEND";

export async function readPng(bytes: Uint8Array): Promise<HiddenData> {
  const chunks = split(bytes);
  const find = (type: string) => chunks.find((each) => each.type === type)?.data;
  const packed = find("iCCP");
  const text = chunks.find(({ type, data }) => type === "iTXt" && startsWith(data, XMP))?.data;
  // After the name: whether it is packed, how, a language and a translated name.
  let start = XMP.length + 2;
  for (let skipped = 0; text && skipped < 2 && start < text.length; start++) if (text[start] === 0) skipped++;
  return {
    exif: find("eXIf"),
    xmp: text && text[XMP.length] === 0 ? text.subarray(start) : undefined,
    profile: packed ? await through(packed.subarray(packed.indexOf(0) + 2), new DecompressionStream("deflate")).catch(() => undefined) : undefined,
  };
}

/** Puts hidden data into a PNG, in place of what was there. The picture itself is not touched. */
export async function writePng(bytes: Uint8Array, { exif, xmp, profile }: HiddenData): Promise<Bytes> {
  const [first, ...others] = split(bytes);
  if (!first) throw new Error("not a PNG");
  const parts: Uint8Array[] = [bytes.subarray(0, SIGNATURE_LENGTH), chunk(first.type, first.data)];
  if (profile) parts.push(chunk("iCCP", join([bytesOf("Color profile\0\0"), await through(profile, new CompressionStream("deflate"))])));
  if (exif) parts.push(chunk("eXIf", exif));
  if (xmp) parts.push(chunk("iTXt", join([bytesOf(XMP), Uint8Array.of(0, 0, 0, 0), xmp])));
  for (const { type, data } of others) if (!PRIVATE.has(type) && !(profile && COLORS.has(type))) parts.push(chunk(type, data));
  return join(parts);
}
