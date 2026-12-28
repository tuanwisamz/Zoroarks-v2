import { expect, test, type Page } from "@playwright/test";
import { describePdf } from "../support/engines";
import { plainPdf } from "../support/make-pdf";
import { addFiles, downloadBytes, openPage, pdfFile } from "./helpers";

const PAGES = 1500;
const long = pdfFile("long.pdf", plainPdf({ pages: PAGES, label: "Long" }));

const watchPauses = (page: Page) =>
  page.evaluate(() => {
    const watch = window as unknown as { longestGap: number };
    watch.longestGap = 0;
    let last = performance.now();
    const tick = (now: number) => {
      watch.longestGap = Math.max(watch.longestGap, now - last);
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
const longestPause = async (page: Page, about: string) => {
  const pause = Math.round(await page.evaluate(() => (window as unknown as { longestGap: number }).longestGap));
  test.info().annotations.push({ type: `longest pause while ${about} (ms)`, description: String(pause) });
  return pause;
};
const drawn = (page: Page) => page.locator("canvas[data-drawn=true]");

/**
 * Waits for a CSS selector, and for a text inside it if given. While Playwright's own expect() waits, it reads
 * the whole page again and again. With 1,500 pages that blocks the browser for seconds, and hides how fast the app is.
 */
const waitFor = (page: Page, selector: string, text = "") =>
  page.waitForFunction(([css, words]) => [...document.querySelectorAll(css)].some((found) => found.textContent?.includes(words)), [selector, text] as const, {
    timeout: 10_000,
  });

test("1,500 pages: only pages near the screen are drawn, and choosing stays quick", async ({ page }) => {
  await openPage(page, "/tools/extract-pages");
  await addFiles(page, [long]);
  await waitFor(page, "canvas[data-drawn=true]");
  await watchPauses(page);
  // Plain CSS here too: finding a page by its role reads all 1,500, and that would count as a pause of the app.
  await page.locator('[aria-label="Page 3"]').click();
  await page.locator('[aria-label="Page 1"]').focus();
  await page.keyboard.press("End");
  await waitFor(page, '[aria-label="Page 1500"]:focus canvas[data-drawn=true]');
  expect(await drawn(page).count()).toBeLessThan(80);
  await page.keyboard.press("Space");
  await waitFor(page, "[role=status]", "2 of 1,500 pages selected");
  await page.locator("button", { hasText: "Select all" }).click();
  await waitFor(page, "[role=status]", "1,500 of 1,500 pages selected");
  expect(await longestPause(page, "choosing")).toBeLessThan(1000);
  await page.getByRole("button", { name: "Clear selection" }).click();
  await page.getByRole("option", { name: "Page 1500", exact: true }).click();
  await page.getByRole("button", { name: "Extract 1 page" }).click();
  const { bytes } = await downloadBytes(page);
  expect(describePdf(bytes).pages.map(({ text }) => text)).toEqual(["Long page 1500"]);
});

test("1,500 pages: dragging a page stays smooth", async ({ page }) => {
  await openPage(page, "/tools/reorder-pages");
  await addFiles(page, [long]);
  await waitFor(page, "canvas[data-drawn=true]");
  const box = (await page.getByRole("button", { name: "Move page 2", exact: true }).boundingBox())!;
  await page.mouse.move(box.x + 20, box.y - 60);
  await watchPauses(page);
  await page.mouse.down();
  // Holding a page at the bottom edge scrolls the list.
  await page.mouse.move(box.x + 60, 780, { steps: 10 });
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(1200);
  await page.mouse.move(box.x + 60, 400, { steps: 4 });
  expect(await longestPause(page, "dragging")).toBeLessThan(500);
  await page.mouse.up();
  await waitFor(page, "button:enabled", "Save new order");
  await page.getByRole("button", { name: "Save new order" }).click();
  const { bytes } = await downloadBytes(page);
  const texts = describePdf(bytes).pages.map(({ text }) => text);
  expect(texts).toHaveLength(PAGES);
  expect(new Set(texts).size).toBe(PAGES);
  expect(texts.indexOf("Long page 2")).toBeGreaterThan(8);
});

test("splitting into 300 files can be cancelled, and works", async ({ page }) => {
  await openPage(page, "/tools/split");
  await addFiles(page, [pdfFile("long.pdf", plainPdf({ pages: 300, label: "Long" }))]);
  await page.getByLabel("Every few pages").check();
  await page.getByRole("button", { name: "Split PDF" }).click();
  await expect(page.getByText("Making the new file")).toBeVisible();
  await page.waitForTimeout(550);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Split PDF" })).toBeFocused();
  await expect.poll(() => page.workers().length).toBe(0);
  await page.getByRole("button", { name: "Split PDF" }).click();
  await expect(page.getByText("300 PDFs are ready")).toBeVisible({ timeout: 25_000 });
});

test("many jobs in a row leave no workers and no growing memory behind", async ({ page, browserName }) => {
  test.skip(browserName === "firefox", "Only Chrome and Edge let a test measure the memory of a page");
  test.setTimeout(90_000);
  await openPage(page, "/tools/remove-pages");
  const devtools = await page.context().newCDPSession(page);
  const memory = async () => {
    await devtools.send("HeapProfiler.collectGarbage");
    const heap = (await devtools.send("Runtime.getHeapUsage")) as { usedSize: number; backingStorageSize?: number };
    return Math.round((heap.usedSize + (heap.backingStorageSize ?? 0)) / 1024 / 1024);
  };
  const file = pdfFile("a.pdf", plainPdf({ pages: 200, label: "A" }));
  const job = async () => {
    await addFiles(page, [file]);
    await expect(drawn(page).first()).toBeVisible();
    await page.getByRole("option", { name: "Page 2", exact: true }).click();
    await page.getByRole("button", { name: "Remove 1 page" }).click();
    await expect(page.getByText("Your PDF is ready")).toBeVisible();
    await page.getByRole("button", { name: "Start again" }).click();
    expect(page.workers()).toHaveLength(0);
  };
  for (let count = 0; count < 3; count++) await job();
  const early = await memory();
  for (let count = 3; count < 15; count++) await job();
  const late = await memory();
  test.info().annotations.push({ type: "memory (MB)", description: `${early} after 3 jobs, ${late} after 15` });
  expect(late).toBeLessThan(early + 10);
});
