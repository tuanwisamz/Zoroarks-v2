import { JobError, toJobError } from "../errors";
import { expectLibheif, loadLibheif } from "../libheif/load";
import { readHeic } from "../libheif/read-heic";
import { loadLibraw } from "../libraw/load";
import { readRaw } from "../libraw/read-raw";
import { orientationOf, uprightExif, usesAdobeColors, type Bytes } from "./exif";
import type { HiddenData } from "./hidden-data";
import { isJpegCut, readJpeg, writeJpeg } from "./jpeg";
import { HEAD_BYTES, photoKind, type PhotoKind } from "./kinds";
import { isPngCut, readPng, writePng } from "./png";
import { adobeRgb, isRgbProfile } from "./profiles";

export interface PhotoChoices {
  format: "jpg" | "png";
  /** Keep the date, camera and location. */
  keepHidden: boolean;
}

export interface NewPhoto {
  file: Blob;
  width: number;
  height: number;
  /** The end of the original is missing, so a part of the photo may be, too. */
  cut: boolean;
}

const JPG_QUALITY = 0.95;
const mime = { jpg: "image/jpeg", png: "image/png" } as const;

/** Tells what kind of photo a file is, or says that this tool cannot read it. */
export async function inspectPhoto(file: Blob): Promise<PhotoKind> {
  if (file.size === 0) throw new JobError("empty-file");
  const kind = photoKind(new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer()));
  if (!kind) throw new JobError("not-photo");
  // Says so right away when this copy of the app has no HEIC engine.
  if (kind === "heic") await expectLibheif();
  return kind;
}

/** A picture to save: a finished file that can stay as it is, or dots on a canvas. */
type Source = { hidden: HiddenData; cut?: boolean } & ({ finished: Bytes } | { canvas: OffscreenCanvas });

function canvasFor(width: number, height: number, format: PhotoChoices["format"]) {
  const canvas = new OffscreenCanvas(width, height);
  const pen = canvas.getContext("2d", { alpha: format === "png" });
  if (!pen) throw new JobError("out-of-memory");
  return { canvas, pen };
}

/** Lets the browser read a JPG or PNG. It turns the photo upright. */
async function decode(bytes: Bytes, type: string, hidden: HiddenData, format: PhotoChoices["format"]): Promise<Source> {
  // With a color profile, the numbers stay as they are, and the new file gets the same profile.
  // Print and grey profiles do not fit the new file, so the browser changes those colors.
  const keepNumbers = !!hidden.profile && isRgbProfile(hidden.profile);
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(new Blob([bytes], { type }), { colorSpaceConversion: keepNumbers ? "none" : "default" });
  } catch (error) {
    throw new JobError(toJobError(error, "damaged-photo").code, undefined, String(error));
  }
  const { canvas, pen } = canvasFor(picture.width, picture.height, format);
  if (format === "jpg") {
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
  }
  pen.drawImage(picture, 0, 0);
  picture.close();
  return { canvas, hidden: { ...hidden, profile: keepNumbers ? hidden.profile : undefined } };
}

async function fromDots(picture: ImageData, seeThrough: boolean, hidden: HiddenData, format: PhotoChoices["format"]): Promise<Source> {
  const { canvas, pen } = canvasFor(picture.width, picture.height, format);
  if (seeThrough && format === "jpg") {
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    const layer = await createImageBitmap(picture);
    pen.drawImage(layer, 0, 0);
    layer.close();
  } else pen.putImageData(picture, 0, 0);
  return { canvas, hidden };
}

/** The smallest Exif that only says how to turn a photo. */
const turnOnly = (orientation: number) =>
  Uint8Array.of(0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0);

/** A JPG that is upright and stays a JPG keeps every dot: it is not saved a second time. */
function fromJpeg(bytes: Bytes, orientation: number, hidden: HiddenData, format: PhotoChoices["format"]): Promise<Source> | Source {
  if (format === "jpg" && orientation === 1) return { finished: bytes, hidden };
  // The browser turns the photo by this note alone, whatever else the file says.
  const plain = writeJpeg(bytes, { exif: orientation === 1 ? undefined : turnOnly(orientation), profile: hidden.profile });
  return decode(plain, mime.jpg, hidden, format);
}

async function read(file: Blob, kind: PhotoKind, format: PhotoChoices["format"]): Promise<Source> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  switch (kind) {
    case "jpg": {
      const hidden = readJpeg(bytes);
      if (!hidden.profile && hidden.exif && usesAdobeColors(hidden.exif)) hidden.profile = adobeRgb();
      return { ...(await fromJpeg(bytes, hidden.exif ? orientationOf(hidden.exif) : 1, hidden, format)), cut: isJpegCut(bytes) };
    }
    case "png": {
      const hidden = await readPng(bytes);
      const cut = isPngCut(bytes);
      if (format === "png") return { finished: bytes, hidden, cut };
      return { ...(await decode(await writePng(bytes, { profile: hidden.profile }), mime.png, hidden, format)), cut };
    }
    case "heic": {
      const { picture, seeThrough, hidden } = await readHeic(await loadLibheif(), bytes);
      return fromDots(picture, seeThrough, hidden, format);
    }
    case "raw": {
      const photo = readRaw(await loadLibraw(), bytes);
      return "camera" in photo ? fromJpeg(photo.camera, photo.orientation, photo.hidden, format) : fromDots(photo.developed, false, photo.hidden, format);
    }
  }
}

async function sizeOf(file: Blob) {
  const picture = await createImageBitmap(file);
  const { width, height } = picture;
  picture.close();
  return { width, height };
}

export async function convertPhoto(file: Blob, { format, keepHidden }: PhotoChoices, onPercent: (percent: number) => void): Promise<NewPhoto> {
  const kind = await inspectPhoto(file);
  onPercent(10);
  const source = await read(file, kind, format);
  onPercent(60);

  let bytes: Bytes;
  let expected: { width: number; height: number } | undefined;
  const { hidden } = source;
  if ("canvas" in source) {
    const { canvas } = source;
    expected = { width: canvas.width, height: canvas.height };
    bytes = new Uint8Array(await (await canvas.convertToBlob({ type: mime[format], quality: JPG_QUALITY })).arrayBuffer());
    // Frees the picture before the result is checked.
    canvas.width = canvas.height = 1;
    if (hidden.exif) hidden.exif = uprightExif(hidden.exif, expected.width, expected.height);
  } else bytes = source.finished;
  onPercent(80);

  const write = format === "jpg" ? writeJpeg : writePng;
  // An upright photo that keeps its type and its hidden data needs no change at all.
  const untouched = kind === format && !("canvas" in source) && keepHidden;
  const made = new Blob([untouched ? bytes : await write(bytes, keepHidden ? hidden : { profile: hidden.profile })], { type: mime[format] });
  const size = await sizeOf(made).catch((error: unknown) => {
    // A damaged photo that was only copied shows itself here.
    throw new JobError(expected ? "incomplete-photo" : "damaged-photo", undefined, String(error));
  });
  if (expected && (size.width !== expected.width || size.height !== expected.height)) throw new JobError("incomplete-photo");
  onPercent(100);
  return { file: made, ...size, cut: source.cut ?? false };
}
