import type { PDFDocument, PDFObject } from "mupdf";
import { toTurn, viewPage } from "./page-geometry";

/** The part of a page to keep, as shares of its shown width and height, from the top left. */
export interface Frame {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type NumberPlace = `${"top" | "bottom"}-${"left" | "center" | "right"}`;

export type PageEdit =
  /** Turns to add, clockwise: one for all pages, or one for each page. */
  | { kind: "rotate"; turns: number | number[] }
  /** Without a list of pages, all pages are cropped. */
  | { kind: "crop"; frame: Frame; pages?: number[] }
  | { kind: "number"; place: NumberPlace; size: number; first: number };

function rotatePage(document: PDFDocument, index: number, add: number) {
  if (toTurn(add) === 0) return;
  document.findPage(index).put("Rotate", toTurn(viewPage(document, index).turn + add));
}

/** Readers show only the crop box. What lies outside stays in the file. */
function cropPage(document: PDFDocument, index: number, frame: Frame) {
  const { width, height, toPage } = viewPage(document, index);
  const corners = [toPage(frame.left * width, frame.top * height), toPage(frame.right * width, frame.bottom * height)] as const;
  const box = document.newArray();
  for (const pick of [Math.min, Math.max]) for (const axis of [0, 1] as const) box.push(pick(corners[0][axis], corners[1][axis]));
  document.findPage(index).put("CropBox", box);
}

const FONT_NAME = "ZoroarksNumbers";
/** All digits are equally wide in Helvetica. */
const DIGIT_WIDTH = 0.556;
const DIGIT_HEIGHT = 0.718;
const LARGEST_MARGIN = 36;
const text = (value: number) => String(Math.round(value * 1000) / 1000);

/** Puts a font in the page's own list, without changing the list of other pages. */
function addFont(document: PDFDocument, page: PDFObject, font: PDFObject) {
  const copy = (original: PDFObject) => {
    const made = document.newDictionary();
    if (original.isDictionary()) original.forEach((value, key) => made.put(key, value));
    return made;
  };
  const resources = copy(page.getInheritable("Resources"));
  const fonts = copy(resources.get("Font"));
  fonts.put(FONT_NAME, font);
  resources.put("Font", fonts);
  page.put("Resources", resources);
}

function numberPages(document: PDFDocument, edit: Extract<PageEdit, { kind: "number" }>, onPage: (index: number) => void) {
  const font = document.addObject({
    Type: document.newName("Font"),
    Subtype: document.newName("Type1"),
    BaseFont: document.newName("Helvetica"),
    Encoding: document.newName("WinAnsiEncoding"),
  });
  // The page's own drawing may leave the page scaled or turned, so it is wrapped.
  const before = document.addStream("q\n", {});
  const [edge, side] = edit.place.split("-");

  for (let index = 0; index < document.countPages(); index++) {
    const view = viewPage(document, index);
    const digits = String(edit.first + index);
    const size = edit.size / view.unit;
    const margin = Math.min(LARGEST_MARGIN / view.unit, 0.06 * Math.min(view.width, view.height));
    const width = digits.length * DIGIT_WIDTH * size;
    const right = side === "left" ? margin : side === "right" ? view.width - margin - width : (view.width - width) / 2;
    const down = edge === "top" ? margin + DIGIT_HEIGHT * size : view.height - margin;
    const [x, y] = view.toPage(right, down);
    const [cos, sin] = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] }[view.turn] as [number, number];

    const page = document.findPage(index);
    addFont(document, page, font);
    // Marked as page decoration, so screen readers skip it.
    const after = document.addStream(
      `\nQ\n/Artifact <</Type /Pagination>> BDC\nq 0 g BT /${FONT_NAME} ${text(size)} Tf ${cos} ${sin} ${-sin} ${cos} ${text(x)} ${text(y)} Tm (${digits}) Tj ET Q\nEMC\n`,
      {},
    );
    const old = page.get("Contents");
    const contents = document.newArray();
    contents.push(before);
    if (old.isArray()) for (let part = 0; part < old.length; part++) contents.push(old.get(part));
    else if (!old.isNull()) contents.push(old);
    contents.push(after);
    page.put("Contents", contents);
    onPage(index);
  }
}

/** Changes the pages of an open document. Nothing else in it is touched. */
export function editPages(document: PDFDocument, edit: PageEdit, onPercent: (percent: number) => void) {
  const count = document.countPages();
  let shown = 0;
  const onPage = (index: number) => {
    const percent = Math.floor((100 * (index + 1)) / count);
    if (percent > shown) onPercent((shown = percent));
  };
  if (edit.kind === "number") return numberPages(document, edit, onPage);
  const chosen = edit.kind === "crop" && edit.pages ? new Set(edit.pages) : undefined;
  for (let index = 0; index < count; index++) {
    if (edit.kind === "rotate") rotatePage(document, index, typeof edit.turns === "number" ? edit.turns : (edit.turns[index] ?? 0));
    else if (!chosen || chosen.has(index)) cropPage(document, index, edit.frame);
    onPage(index);
  }
}
