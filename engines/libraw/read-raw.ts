import { JobError } from "../errors";
import { exifFromRaw, usesAdobeColors, type RawParts } from "../photos/exif";
import { startsWith, type HiddenData } from "../photos/hidden-data";
import { readJpeg } from "../photos/jpeg";
import { adobeRgb } from "../photos/profiles";
import { canonLists } from "./canon-lists";
import type { LibrawFile } from "./load";

export type RawPhoto = { hidden: HiddenData } & (
  | { /** The picture the camera made, and how to turn it, as in Exif. */ camera: Uint8Array<ArrayBuffer>; orientation: number }
  | { developed: ImageData }
);

/** From this share of the sensor's size, the camera's own picture counts as full size. */
const FULL_SIZE = 0.9;
const orientations: Record<number, number> = { 3: 3, 5: 8, 6: 6 };

const developSettings = { useCameraWb: true, outputColor: 1, outputBps: 8 };

function toImageData({ width, height, data, colors = 3 }: { width: number; height: number; data: Uint8Array; colors?: number }): ImageData {
  const picture = new ImageData(width, height);
  const to = picture.data;
  for (let from = 0, at = 0; at < to.length; from += colors, at += 4) {
    to[at] = data[from] ?? 0;
    to[at + 1] = data[from + (colors > 1 ? 1 : 0)] ?? 0;
    to[at + 2] = data[from + (colors > 1 ? 2 : 0)] ?? 0;
    to[at + 3] = 255;
  }
  return picture;
}

/** Takes the picture the camera made when it is full size, and develops the raw data when it is not. */
export function readRaw(engine: LibrawFile, bytes: Uint8Array): RawPhoto {
  // The engine takes over the bytes it is given.
  try {
    engine.open(bytes.slice(), developSettings);
  } catch (error) {
    throw new JobError("not-photo", undefined, String(error));
  }
  const { width, height, flip } = engine.metadata(false);
  let camera: ReturnType<LibrawFile["thumbnailData"]>;
  try {
    camera = engine.thumbnailData();
  } catch {
    // Without a camera picture, the raw data is developed.
  }
  const isJpeg = camera?.data[0] === 0xff && camera.data[1] === 0xd8;
  const cameraHidden = camera && isJpeg ? readJpeg(camera.data) : {};
  const parts: RawParts | undefined = startsWith(bytes.subarray(4), "ftypcrx") ? canonLists(bytes) : { main: bytes };

  /** Without the lists of the file itself, what the camera wrote into its own picture is next best. */
  const hiddenFor = (across: number, down: number): HiddenData => {
    try {
      const own = parts && exifFromRaw(parts, across, down);
      if (own) return { exif: own };
    } catch (error) {
      console.info(`Hidden photo data could not be read: ${String(error)}`);
    }
    return { exif: cameraHidden.exif, xmp: cameraHidden.xmp };
  };

  const [long, short] = [Math.max(width, height), Math.min(width, height)];
  if (camera && isJpeg && Math.max(camera.width, camera.height) >= long * FULL_SIZE && Math.min(camera.width, camera.height) >= short * FULL_SIZE) {
    // The engine reports the upright size. Some phones turn their own picture already, and then both match.
    const turnedAlready = (flip === 5 || flip === 6) && camera.width < camera.height === width < height;
    const orientation = turnedAlready ? 1 : (orientations[flip] ?? 1);
    const [across, down] = orientation > 4 ? [camera.height, camera.width] : [camera.width, camera.height];
    const hidden = hiddenFor(across, down);
    hidden.profile = cameraHidden.profile ?? (hidden.exif && usesAdobeColors(hidden.exif) ? adobeRgb() : undefined);
    return { camera: camera.data, orientation, hidden };
  }

  try {
    const developed = toImageData(engine.imageData());
    return { developed, hidden: hiddenFor(developed.width, developed.height) };
  } catch (error) {
    throw new JobError("damaged-photo", undefined, String(error));
  }
}
