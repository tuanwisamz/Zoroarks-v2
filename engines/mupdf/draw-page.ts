import type { PDFDocument } from "mupdf";
import type { Mupdf } from "./load";

/** Draws a page on white, with its comments and form fields, as large as fits. */
export function drawPage(mupdf: Mupdf, document: PDFDocument, index: number, width: number, height: number): ImageData {
  const page = document.loadPage(index);
  try {
    const [left, top, right, bottom] = page.getBounds();
    const scale = Math.min(width / (right - left), height / (bottom - top));
    const pixmap = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false, true);
    try {
      const [across, down, stride] = [pixmap.getWidth(), pixmap.getHeight(), pixmap.getStride()];
      const from = pixmap.getPixels();
      const picture = new ImageData(across, down);
      const to = picture.data;
      for (let row = 0, target = 0; row < down; row++) {
        for (let source = row * stride, end = source + across * 3; source < end; source += 3, target += 4) {
          to[target] = from[source] ?? 0;
          to[target + 1] = from[source + 1] ?? 0;
          to[target + 2] = from[source + 2] ?? 0;
          to[target + 3] = 255;
        }
      }
      return picture;
    } finally {
      pixmap.destroy();
    }
  } finally {
    page.destroy();
  }
}
