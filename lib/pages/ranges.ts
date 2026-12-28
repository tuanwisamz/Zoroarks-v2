/** First and last page, counted from 1. */
export type PageRange = [first: number, last: number];

export type RangeProblem = { kind: "empty" } | { kind: "unclear"; part: string } | { kind: "zero" } | { kind: "backwards"; part: string };

/** Reads "1-3, 5, 8-10". Any kind of dash works, and so does a semicolon. */
export function readRanges(text: string): { ranges: PageRange[] } | { problem: RangeProblem } {
  const parts = text
    .split(/[,;\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return { problem: { kind: "empty" } };
  const ranges: PageRange[] = [];
  for (const part of parts) {
    const match = /^(\d{1,9})(?:\s*[-\u2010-\u2015\u2212]\s*(\d{1,9}))?$/.exec(part);
    if (!match) return { problem: { kind: "unclear", part } };
    const first = Number(match[1]);
    const last = Number(match[2] ?? match[1]);
    if (first === 0 || last === 0) return { problem: { kind: "zero" } };
    if (last < first) return { problem: { kind: "backwards", part } };
    ranges.push([first, last]);
  }
  return { ranges };
}

/** Cuts a number of pages into equal parts. The last one may be shorter. */
export function everyFewPages(pages: number, size: number): PageRange[] {
  const ranges: PageRange[] = [];
  for (let first = 1; first <= pages; first += size) ranges.push([first, Math.min(pages, first + size - 1)]);
  return ranges;
}

export const rangeText = ([first, last]: PageRange) => (first === last ? `${first}` : `${first}-${last}`);

/** Page positions as the engines count them, from 0. */
export const positionsIn = ([first, last]: PageRange) => Array.from({ length: last - first + 1 }, (_, index) => first - 1 + index);

/** Pages that no range covers. */
export function pagesLeftOut(ranges: PageRange[], pages: number): PageRange[] {
  const left: PageRange[] = [];
  let next = 1;
  for (const [first, last] of [...ranges].sort((a, b) => a[0] - b[0])) {
    if (first > next) left.push([next, first - 1]);
    next = Math.max(next, last + 1);
  }
  if (next <= pages) left.push([next, pages]);
  return left;
}
