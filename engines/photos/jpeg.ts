import type { Bytes } from "./exif";
import { bytesOf, join, startsWith, type HiddenData } from "./hidden-data";

const EXIF = "Exif\0\0";
const XMP = "http://ns.adobe.com/xap/1.0/\0";
const PROFILE = "ICC_PROFILE\0";
const MOST_IN_SEGMENT = 65533;

const [START, IMAGE_DATA, FIRST_APP, LAST_APP, COMMENT] = [0xd8, 0xda, 0xe0, 0xef, 0xfe];

interface Segment {
  marker: number;
  /** Without the marker and the length. */
  data: Uint8Array;
}

/** Splits a JPG into the segments before the picture, and the rest. */
function split(bytes: Uint8Array): { segments: Segment[]; rest: Uint8Array } {
  const segments: Segment[] = [];
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1] ?? 0;
    if (marker === 0xff) {
      at++;
      continue;
    }
    if (marker === IMAGE_DATA) break;
    const length = ((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0);
    segments.push({ marker, data: bytes.subarray(at + 4, at + 2 + length) });
    at += 2 + length;
  }
  return { segments, rest: bytes.subarray(at) };
}

const segment = (marker: number, ...parts: Uint8Array[]) => {
  const data = join(parts);
  return join([Uint8Array.of(0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 0xff), data]);
};

export function readJpeg(bytes: Uint8Array): HiddenData {
  const { segments } = split(bytes);
  const pick = (marker: number, name: string) => segments.filter(({ marker: own, data }) => own === marker && startsWith(data, name));
  const [exif] = pick(0xe1, EXIF);
  const [xmp] = pick(0xe1, XMP);
  // A long profile is cut into numbered pieces.
  const pieces = pick(0xe2, PROFILE).toSorted((a, b) => (a.data[PROFILE.length] ?? 0) - (b.data[PROFILE.length] ?? 0));
  return {
    exif: exif?.data.subarray(EXIF.length),
    xmp: xmp?.data.subarray(XMP.length),
    profile: pieces.length > 0 ? join(pieces.map(({ data }) => data.subarray(PROFILE.length + 2))) : undefined,
  };
}

/** Puts hidden data in front of a picture, in place of what was there. The picture itself is not touched. */
export function writeJpeg(bytes: Uint8Array, { exif, xmp, profile }: HiddenData): Bytes {
  const { segments, rest } = split(bytes);
  // Two kinds stay: the plain JPG start, and the note that says how the colors are stored.
  const kept = segments.filter(
    ({ marker, data }) => (marker < FIRST_APP || marker > LAST_APP) && marker !== COMMENT ? true : (marker === 0xe0 && startsWith(data, "JFIF\0")) || (marker === 0xee && startsWith(data, "Adobe")),
  );
  const isStart = ({ marker }: Segment) => marker === 0xe0;
  const parts: Uint8Array[] = [Uint8Array.of(0xff, START), ...kept.filter(isStart).map(({ marker, data }) => segment(marker, data))];
  if (exif && exif.length + EXIF.length <= MOST_IN_SEGMENT) parts.push(segment(0xe1, bytesOf(EXIF), exif));
  if (xmp && xmp.length + XMP.length <= MOST_IN_SEGMENT) parts.push(segment(0xe1, bytesOf(XMP), xmp));
  if (profile) {
    const room = MOST_IN_SEGMENT - PROFILE.length - 2;
    const count = Math.ceil(profile.length / room);
    for (let index = 0; index < count; index++) {
      parts.push(segment(0xe2, bytesOf(PROFILE), Uint8Array.of(index + 1, count), profile.subarray(index * room, (index + 1) * room)));
    }
  }
  parts.push(...kept.filter((each) => !isStart(each)).map(({ marker, data }) => segment(marker, data)), withoutTail(rest));
  return join(parts);
}

/** Finds the end of the photo, or nothing when the file stops before it. */
function endOf(rest: Uint8Array): number | undefined {
  for (let at = 2; at + 1 < rest.length; at++) {
    if (rest[at] !== 0xff) continue;
    const marker = rest[at + 1] ?? 0;
    if (marker === 0xd9) return at + 2;
    // Inside the picture, other markers start a segment whose content must be skipped.
    if (marker >= 0xc0 && marker !== 0xff && !(marker >= 0xd0 && marker <= 0xd8)) at += 1 + (((rest[at + 2] ?? 0) << 8) | (rest[at + 3] ?? 0));
  }
  return undefined;
}

/** Phones can add a short film or extra pictures after the end of the photo. */
const withoutTail = (rest: Uint8Array) => rest.subarray(0, endOf(rest));

/** A copy that was interrupted. Browsers may still show the part that arrived. */
export const isJpegCut = (bytes: Uint8Array) => endOf(split(bytes).rest) === undefined;
