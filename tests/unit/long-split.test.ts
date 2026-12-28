import { expect, it } from "vitest";
import { pickPages } from "@/engines/pick-pages";
import { everythingIn, mupdf, newQpdf } from "../support/engines";
import { taggedPdf } from "../support/make-pdf";

// On its own, because it takes several seconds and test files run side by side.
it("splits 600 pages into 600 small files without leftovers", { timeout: 60_000 }, async () => {
  const files: Uint8Array[] = [];
  const percents: number[] = [];
  const groups = Array.from({ length: 600 }, (_, page) => [page]);
  const input = { data: taggedPdf({ pages: 600, label: "S" }) };
  await pickPages(mupdf, newQpdf, input, groups, (bytes) => files.push(bytes), (percent) => percents.push(percent));
  expect(files).toHaveLength(600);
  expect(everythingIn(files[599]!)).toMatch(/S page 600/);
  expect(everythingIn(files[599]!)).not.toMatch(/S (page|tag) (?!600)/);
  expect(Math.max(...files.map(({ length }) => length))).toBeLessThan(3000);
  expect(percents).toEqual([...percents].sort((a, b) => a - b));
  expect(percents.at(-1)).toBe(100);
});
