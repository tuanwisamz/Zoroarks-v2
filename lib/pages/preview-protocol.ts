/** Messages between a tool and the worker that draws its page previews. */
export type PreviewRequest =
  | { type: "open"; mupdf: WebAssembly.Module; file: Blob; password?: string }
  /** Draws a page as large as fits in this many pixels. */
  | { type: "draw"; id: number; page: number; width: number; height: number };

/** No picture means that the page could not be drawn. */
export interface PreviewAnswer {
  id: number;
  picture?: ImageBitmap;
}
