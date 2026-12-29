import type { Image, PDFDocument, PDFObject, Pixmap } from "mupdf";
import type { Mupdf } from "./load";

export type CompressLevel = "low" | "medium" | "high";

/** Pictures sharper than this many dots per inch get smaller, and are saved as JPG with this quality. */
const levels: Record<CompressLevel, { dots: number; quality: number }> = {
  low: { dots: 200, quality: 85 },
  medium: { dots: 150, quality: 75 },
  high: { dots: 100, quality: 55 },
};

/** Pictures only a little too sharp keep their size, because every change costs some sharpness. */
const TOLERANCE = 1.25;
/** A new picture must save at least this share, or the old one stays. */
const WORTH_IT = 0.9;
const TOO_SMALL_TO_MATTER = 4096;

type Sharpness = Map<string, number>;
const sizeKey = (width: number, height: number) => `${width}x${height}`;

/**
 * Finds how sharp each picture appears, in dots per inch. The engine does not say
 * which part of the file a shown picture comes from, so pictures are told apart by
 * their size in dots. If several share one, the largest one shown on a page counts.
 */
function measure(mupdf: Mupdf, document: PDFDocument, onPercent: (share: number) => void): Sharpness {
  const found: Sharpness = new Map();
  const note = (image: Image, [a, b, c, d]: number[]) => {
    const [width, height] = [image.getWidth(), image.getHeight()];
    const across = Math.hypot(a ?? 0, b ?? 0) / 72;
    const down = Math.hypot(c ?? 0, d ?? 0) / 72;
    if (across <= 0 || down <= 0) return;
    const key = sizeKey(width, height);
    found.set(key, Math.min(found.get(key) ?? Infinity, width / across, height / down));
  };
  const watcher = new mupdf.Device({
    fillImage(image, matrix) {
      note(image, matrix);
      const mask = image.getMask();
      if (mask) note(mask, matrix);
    },
  });
  const pages = document.countPages();
  for (let index = 0; index < pages; index++) {
    const page = document.loadPage(index);
    try {
      page.run(watcher, mupdf.Matrix.identity);
    } catch {
      // A page that cannot be drawn completely keeps the pictures that were not seen.
    } finally {
      page.destroy();
    }
    onPercent((index + 1) / pages);
  }
  watcher.close();
  watcher.destroy();
  return found;
}

const nameOf = (value: PDFObject) => (value.isName() ? value.asName() : "");
const lastFilter = (picture: PDFObject) => {
  const filter = picture.get("Filter");
  return nameOf(filter.isArray() ? filter.get(filter.length - 1) : filter);
};

/** Leaves out what must stay exact: black and white scans, stencils and see-through colors. */
function canShrink(picture: PDFObject): boolean {
  if (nameOf(picture.get("Subtype")) !== "Image") return false;
  if (picture.get("ImageMask").isBoolean() && picture.get("ImageMask").asBoolean()) return false;
  if (["CCITTFaxDecode", "JBIG2Decode"].includes(lastFilter(picture))) return false;
  const bits = picture.get("BitsPerComponent");
  if (bits.isNumber() && bits.asNumber() === 1) return false;
  return !picture.get("Mask").isArray() && picture.get("Matte").isNull() && picture.get("SMaskInData").isNull();
}

function resize(mupdf: Mupdf, pixels: Pixmap, width: number, height: number): Pixmap {
  const space = pixels.getColorSpace();
  const smaller = new mupdf.Pixmap(space ?? mupdf.ColorSpace.DeviceGray, [0, 0, width, height], false);
  smaller.clear(255);
  const picture = new mupdf.Image(pixels);
  const pen = new mupdf.DrawDevice(mupdf.Matrix.identity, smaller);
  pen.fillImage(picture, [width, 0, 0, height, 0, 0], 1);
  pen.close();
  pen.destroy();
  picture.destroy();
  return smaller;
}

/**
 * The same numbers without their color profile. When the engine writes a JPG, it
 * turns colors with a profile into standard ones. The PDF still holds the profile,
 * so readers would apply it a second time.
 */
function withoutProfile(mupdf: Mupdf, pixels: Pixmap): Pixmap {
  const space = pixels.getNumberOfComponents() === 1 ? mupdf.ColorSpace.DeviceGray : mupdf.ColorSpace.DeviceRGB;
  const plain = new mupdf.Pixmap(space, [0, 0, pixels.getWidth(), pixels.getHeight()], false);
  // Read last: making a picture can move the memory of the engine.
  plain.getPixels().set(pixels.getPixels());
  return plain;
}

/** Replaces a picture by a smaller one, if that saves enough. */
function shrink(mupdf: Mupdf, document: PDFDocument, picture: PDFObject, sharpness: number, level: CompressLevel) {
  const old = picture.readRawStream();
  const oldSize = old.getLength();
  old.destroy();
  if (oldSize < TOO_SMALL_TO_MATTER) return;

  const { dots, quality } = levels[level];
  const loaded = document.loadImage(picture);
  const owned: { destroy(): void }[] = [loaded];
  try {
    let pixels = loaded.toPixmap();
    owned.push(pixels);
    const colors = picture.get("ColorSpace");
    const palette = colors.isArray() && nameOf(colors.get(0)) === "Indexed";
    if (palette) owned.push((pixels = pixels.convertToColorSpace(mupdf.ColorSpace.DeviceRGB)));
    if (pixels.getAlpha()) return;
    const parts = pixels.getNumberOfComponents();
    const photo = parts === 1 || parts === 3;

    const share = sharpness > dots * TOLERANCE ? dots / sharpness : 1;
    const width = Math.max(1, Math.round(pixels.getWidth() * share));
    const height = Math.max(1, Math.round(pixels.getHeight() * share));
    if (share < 1) owned.push((pixels = resize(mupdf, pixels, width, height)));

    if (photo) {
      owned.push((pixels = withoutProfile(mupdf, pixels)));
      const made = pixels.asJPEG(quality, false);
      if (made.byteLength > oldSize * WORTH_IT) return;
      picture.writeRawStream(made);
      picture.put("Filter", document.newName("DCTDecode"));
    } else {
      // Some readers show JPGs with print colors wrongly, so these are only made smaller, and packed when saving.
      if (share === 1 || lastFilter(picture) === "DCTDecode") return;
      picture.writeStream(new Uint8Array(pixels.getPixels()));
      picture.delete("Filter");
    }
    picture.put("Width", width);
    picture.put("Height", height);
    picture.put("BitsPerComponent", 8);
    if (palette || colors.isNull()) picture.put("ColorSpace", document.newName(palette || parts === 3 ? "DeviceRGB" : "DeviceGray"));
    // The pixels already have these applied.
    picture.delete("DecodeParms");
    picture.delete("Decode");
  } finally {
    for (const each of owned.reverse()) each.destroy();
  }
}

/** Makes the pictures of a PDF smaller. Text, lines and black and white scans are not touched. */
export function shrinkPictures(mupdf: Mupdf, document: PDFDocument, level: CompressLevel, onPercent: (percent: number) => void) {
  let shown = -1;
  const report = (percent: number) => {
    if (Math.floor(percent) > shown) onPercent((shown = Math.floor(percent)));
  };
  const sharpness = measure(mupdf, document, (share) => report(share * 25));
  const count = document.countObjects();
  for (let number = 1; number < count; number++) {
    const picture = document.newIndirect(number);
    if (picture.isStream() && canShrink(picture)) {
      const dots = sharpness.get(sizeKey(picture.get("Width").asNumber(), picture.get("Height").asNumber()));
      try {
        // A picture that no page shows has no known size, so it stays as it is.
        if (dots !== undefined) shrink(mupdf, document, picture, dots, level);
      } catch (error) {
        // One unusual picture must not stop the rest. It stays as it was.
        console.info(`A picture was left as it is: ${String(error)}`);
      }
    }
    report(25 + (75 * number) / count);
  }
}
