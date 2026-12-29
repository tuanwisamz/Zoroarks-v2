import type { Bytes } from "./exif";

/** What a photo file carries besides its dots. */
export interface HiddenData {
  /** Date, camera, settings and location. */
  exif?: Uint8Array;
  /** Newer kind of the same, as text. */
  xmp?: Uint8Array;
  /** The color profile. Without it, colors can look wrong, so it always stays. */
  profile?: Uint8Array;
}

/** Joins pieces into one block of bytes. */
export function join(parts: Uint8Array[]): Bytes {
  const all = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

export const bytesOf = (text: string) => Uint8Array.from(text, (letter) => letter.charCodeAt(0));
export const startsWith = (bytes: Uint8Array, text: string) => {
  for (let index = 0; index < text.length; index++) if (bytes[index] !== text.charCodeAt(index)) return false;
  return true;
};
