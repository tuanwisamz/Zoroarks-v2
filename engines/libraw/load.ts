import { JobError } from "../errors";

export interface RawFacts {
  /** The size after turning it upright. */
  width: number;
  height: number;
  /** How to turn the picture: 0 not at all, 3 upside down, 5 left, 6 right. */
  flip: number;
}

export interface RawPicture {
  width: number;
  height: number;
  /** For a camera picture: 0 means JPG. */
  format?: string;
  colors?: number;
  data: Uint8Array<ArrayBuffer>;
}

/** The parts of LibRaw this app uses. */
export interface LibrawFile {
  open(bytes: Uint8Array, settings: Record<string, unknown>): unknown;
  metadata(everything: boolean): RawFacts;
  thumbnailData(): RawPicture | undefined;
  imageData(): RawPicture;
}

/** Starts LibRaw inside a worker. The copy in public/engines was changed by scripts/patch-libraw.mjs. */
export async function loadLibraw(): Promise<LibrawFile> {
  try {
    const address = "/engines/libraw/libraw.js";
    const engine = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ address)) as {
      default: () => Promise<{ LibRaw: new () => LibrawFile }>;
    };
    const { LibRaw } = await engine.default();
    return new LibRaw();
  } catch (error) {
    throw new JobError("engine-load", undefined, String(error));
  }
}
