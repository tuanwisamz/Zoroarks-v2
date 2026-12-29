const units = ["bytes", "KB", "MB", "GB"] as const;

/** Sizes as Windows shows them, where 1 KB is 1,024 bytes. */
export function formatSize(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${value.toLocaleString("en", { maximumFractionDigits: digits })} ${units[unit]}`;
}

export const plural = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString("en")} ${count === 1 ? one : many}`;

/** "a", "a and b", or "a, b and c". */
export const listOf = (words: string[]) => (words.length < 2 ? words.join() : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

const LONG_NAME = 16;
const KEPT_END = 12;

/** Splits a long name, so the middle can be hidden while its ending stays visible. */
export function splitName(name: string): { start: string; end: string } {
  const letters = Array.from(name);
  if (letters.length <= LONG_NAME) return { start: name, end: "" };
  return { start: letters.slice(0, -KEPT_END).join(""), end: letters.slice(-KEPT_END).join("") };
}

const MOST_GROUPS = 8;

/** [4, 5, 6, 9] becomes "Pages 4-6 and 9", and [2] becomes "Page 2". A long list only becomes "120 pages". */
export function pageList(pages: number[]): string {
  const groups: [first: number, last: number][] = [];
  for (const page of pages) {
    const group = groups.at(-1);
    if (group && page === group[1] + 1) group[1] = page;
    else groups.push([page, page]);
  }
  if (groups.length > MOST_GROUPS) return plural(pages.length, "page");
  const words = groups.flatMap(([first, last]) => (last - first > 1 ? [`${first}-${last}`] : last > first ? [`${first}`, `${last}`] : [`${first}`]));
  return `${pages.length === 1 ? "Page" : "Pages"} ${listOf(words)}`;
}
