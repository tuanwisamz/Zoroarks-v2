export type PhotoKind = "jpg" | "png" | "heic" | "raw";

/** Enough of a file to tell what it is. */
export const HEAD_BYTES = 64;

const text = (bytes: Uint8Array, start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));

const HEIC_BRANDS = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx", "hevm", "hevs"]);
/** Names that several formats share. The names after them tell which one it is. */
const SHARED_BRANDS = new Set(["mif1", "msf1", "mif2"]);
/** How RAW files begin: the general TIFF start, and the ones of Panasonic, Olympus, Fujifilm, Minolta, Sigma and early Canon. */
const RAW_STARTS = ["II*\0", "MM\0*", "IIU\0", "IIRO", "IIRS", "MMOR", "FUJIFILM", "\0MRM", "FOVb"];

/** Looks at the content, because a file name can say anything. */
export function photoKind(head: Uint8Array): PhotoKind | undefined {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpg";
  if (text(head, 0, 8) === "\x89PNG\r\n\x1a\n") return "png";
  if (text(head, 4, 8) === "ftyp") {
    const main = text(head, 8, 12);
    if (main === "crx ") return "raw";
    const size = new DataView(head.buffer, head.byteOffset).getUint32(0);
    const brands = [main];
    for (let at = 16; at + 4 <= Math.min(size, head.length); at += 4) brands.push(text(head, at, at + 4));
    if (HEIC_BRANDS.has(main) || (SHARED_BRANDS.has(main) && brands.some((brand) => HEIC_BRANDS.has(brand)))) return "heic";
    return undefined;
  }
  if (RAW_STARTS.some((start) => text(head, 0, start.length) === start) || text(head, 6, 14) === "HEAPCCDR") return "raw";
  return undefined;
}
