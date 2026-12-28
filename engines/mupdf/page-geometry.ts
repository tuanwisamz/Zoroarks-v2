import type { PDFDocument, PDFObject } from "mupdf";

export type Turn = 0 | 90 | 180 | 270;

export const toTurn = (degrees: number): Turn => ((((Math.round(degrees / 90) * 90) % 360) + 360) % 360) as Turn;

interface Box {
  left: number;
  bottom: number;
  right: number;
  top: number;
}

const LETTER: Box = { left: 0, bottom: 0, right: 612, top: 792 };

function readBox(box: PDFObject): Box | undefined {
  if (!box.isArray() || box.length < 4) return undefined;
  const [a = 0, b = 0, c = 0, d = 0] = [0, 1, 2, 3].map((index) => box.get(index).asNumber());
  const read = { left: Math.min(a, c), bottom: Math.min(b, d), right: Math.max(a, c), top: Math.max(b, d) };
  return read.right - read.left > 0 && read.top - read.bottom > 0 ? read : undefined;
}

/** The part of a page that readers show, and how it is turned. */
export interface PageView {
  box: Box;
  turn: Turn;
  /** Size as shown, after turning. */
  width: number;
  height: number;
  /** How large one unit is, in points. Almost always 1. */
  unit: number;
  /** Translates a place on the shown page, from the top left, to the page's own coordinates. */
  toPage: (right: number, down: number) => [number, number];
}

export function viewPage(document: PDFDocument, index: number): PageView {
  const page = document.findPage(index);
  const paper = readBox(page.getInheritable("MediaBox")) ?? LETTER;
  const crop = readBox(page.getInheritable("CropBox")) ?? paper;
  const shown = {
    left: Math.max(paper.left, crop.left),
    bottom: Math.max(paper.bottom, crop.bottom),
    right: Math.min(paper.right, crop.right),
    top: Math.min(paper.top, crop.top),
  };
  const box = shown.right > shown.left && shown.top > shown.bottom ? shown : paper;
  const rotate = page.getInheritable("Rotate");
  const turn = toTurn(rotate.isNumber() ? rotate.asNumber() : 0);
  const sideways = turn === 90 || turn === 270;
  const [width, height] = [box.right - box.left, box.top - box.bottom];
  const userUnit = page.get("UserUnit");
  return {
    box,
    turn,
    width: sideways ? height : width,
    height: sideways ? width : height,
    unit: userUnit.isNumber() && userUnit.asNumber() > 0 ? userUnit.asNumber() : 1,
    toPage(right, down) {
      if (turn === 90) return [box.left + down, box.bottom + right];
      if (turn === 180) return [box.right - right, box.bottom + down];
      if (turn === 270) return [box.right - down, box.top - right];
      return [box.left + right, box.top - down];
    },
  };
}
