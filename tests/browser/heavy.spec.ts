import { expect, test } from "@playwright/test";
import { describePdf } from "../support/engines";
import { plainPdf } from "../support/make-pdf";
import { addFiles, downloadBytes, openMerge, pdfFile } from "./helpers";

const long = (name: string) => pdfFile(name, plainPdf({ pages: 600, label: name }));

test("stays responsive while merging 1,200 pages", async ({ page }) => {
  await openMerge(page);
  await addFiles(page, [long("a.pdf"), long("b.pdf")]);
  await expect(page.getByRole("button", { name: "Merge 2 PDFs" })).toBeEnabled();
  await page.evaluate(() => {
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
  await page.getByRole("button", { name: "Merge 2 PDFs" }).click();
  await expect(page.getByText("Your PDF is ready")).toBeVisible();
  const longestGap = await page.evaluate(() => (window as unknown as { longestGap: number }).longestGap);
  test.info().annotations.push({ type: "longest pause (ms)", description: String(Math.round(longestGap)) });
  expect(longestGap).toBeLessThan(500);
  const { bytes } = await downloadBytes(page);
  const { pages } = describePdf(bytes);
  expect(pages).toHaveLength(1200);
  expect(pages[1199]?.text).toBe("b.pdf page 600");
});

test("cancel stops the job, closes its worker and keeps the files", async ({ page }) => {
  await openMerge(page);
  await addFiles(page, Array.from({ length: 12 }, (_, index) => long(`${index}.pdf`)));
  await page.getByRole("button", { name: "Merge 12 PDFs" }).click();
  await expect.poll(() => page.workers().length).toBe(1);
  // The first half second is ignored, so that a double-click cannot cancel.
  await page.waitForTimeout(550);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Merge 12 PDFs" })).toBeEnabled();
  await expect.poll(() => page.workers().length).toBe(0);
  await expect(page.getByText("Your PDF is ready")).toBeHidden();
});

test("a double-click on Merge does not cancel it", async ({ page }) => {
  await openMerge(page);
  await addFiles(page, [long("a.pdf"), long("b.pdf")]);
  await page.getByRole("button", { name: "Merge 2 PDFs" }).dblclick();
  await expect(page.getByText("Your PDF is ready")).toBeVisible();
});

test("asks before closing the tab, but only during a job", async ({ page }) => {
  await openMerge(page);
  await addFiles(page, Array.from({ length: 12 }, (_, index) => long(`${index}.pdf`)));
  const asksToStay = () => page.evaluate(() => !window.dispatchEvent(new Event("beforeunload", { cancelable: true })));
  await expect(page.getByRole("button", { name: "Merge 12 PDFs" })).toBeEnabled();
  expect(await asksToStay()).toBe(false);
  await page.getByRole("button", { name: "Merge 12 PDFs" }).click();
  await expect.poll(asksToStay).toBe(true);
  await expect(page.getByText("Your PDF is ready")).toBeVisible();
  expect(await asksToStay()).toBe(false);
});

test("20 jobs in a row leave no workers and no growing memory behind", async ({ page, browserName }) => {
  test.skip(browserName === "firefox", "Only Chrome and Edge let a test measure the memory of a page");
  test.setTimeout(90_000);
  await openMerge(page);
  const devtools = await page.context().newCDPSession(page);
  const memory = async () => {
    await devtools.send("HeapProfiler.collectGarbage");
    const heap = (await devtools.send("Runtime.getHeapUsage")) as { usedSize: number; backingStorageSize?: number };
    return Math.round((heap.usedSize + (heap.backingStorageSize ?? 0)) / 1024 / 1024);
  };
  // Finished PDFs live outside the page's own memory, so they are counted instead.
  const resultsStillHeld = async () => {
    const { result: prototype } = await devtools.send("Runtime.evaluate", { expression: "Blob.prototype" });
    const { objects } = await devtools.send("Runtime.queryObjects", { prototypeObjectId: prototype.objectId! });
    const { result } = await devtools.send("Runtime.callFunctionOn", {
      objectId: objects.objectId!,
      functionDeclaration: "function () { return this.filter((item) => item.constructor === Blob).length; }",
      returnByValue: true,
    });
    // The list itself keeps every file in it alive.
    await devtools.send("Runtime.releaseObject", { objectId: objects.objectId! });
    return result.value as number;
  };
  const files = [long("a.pdf"), long("b.pdf")];
  const runJob = async () => {
    await addFiles(page, files);
    await page.getByRole("button", { name: "Merge 2 PDFs" }).click();
    await expect(page.getByText("Your PDF is ready")).toBeVisible();
  };
  const startAgain = async () => {
    await page.getByRole("button", { name: "Start again" }).click();
    expect(page.workers()).toHaveLength(0);
  };
  for (let job = 0; job < 3; job++) {
    await runJob();
    await startAgain();
  }
  const early = await memory();
  for (let job = 3; job < 19; job++) {
    await runJob();
    await startAgain();
  }
  await runJob();
  expect(await resultsStillHeld()).toBe(1);
  await startAgain();
  const late = await memory();
  test.info().annotations.push({ type: "memory (MB)", description: `${early} after 3 jobs, ${late} after 20` });
  expect(late).toBeLessThan(early + 10);
  expect(await resultsStillHeld()).toBe(0);
});
