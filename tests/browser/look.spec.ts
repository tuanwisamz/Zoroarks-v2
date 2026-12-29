import AxeBuilder from "@axe-core/playwright";
import { devices, expect, test, type Page } from "@playwright/test";
import { lockPdf } from "../support/engines";
import { plainPdf } from "../support/make-pdf";
import { testHeic, testPng } from "../support/make-photo";
import { addFiles, openMerge, openPage, pdfFile, photoFile } from "./helpers";

const problemsOn = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
  return violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target).join(", ")}`);
};

const scrollsSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

for (const theme of ["light", "dark"]) {
  test(`has no accessibility problems in ${theme} mode`, async ({ page }) => {
    await openPage(page, "/");
    if (theme === "dark") await page.getByRole("switch", { name: "Dark mode" }).click();
    expect(await problemsOn(page)).toEqual([]);
    await addFiles(page, [pdfFile("c.pdf", plainPdf({ pages: 1, label: "C" }))]);
    expect(await problemsOn(page)).toEqual([]);
    await page.getByRole("button", { name: "Remove", exact: true }).click();

    await page.getByRole("link", { name: "Merge" }).click();
    await expect(page.getByRole("button", { name: "Choose PDF files" })).toBeVisible();
    expect(await problemsOn(page)).toEqual([]);

    await addFiles(page, [
      pdfFile("a.pdf", plainPdf({ pages: 1, label: "A" })),
      pdfFile("b.pdf", plainPdf({ pages: 1, label: "B" })),
      pdfFile("locked.pdf", lockPdf(plainPdf({ pages: 1, label: "L" }), "x")),
      pdfFile("notes.pdf", new TextEncoder().encode("text")),
    ]);
    await expect(page.getByRole("button", { name: "Merge 2 PDFs" })).toBeEnabled();
    expect(await problemsOn(page)).toEqual([]);

    await page.getByRole("button", { name: "Merge 2 PDFs" }).click();
    await expect(page.getByText("Your PDF is ready")).toBeVisible();
    expect(await problemsOn(page)).toEqual([]);
  });

  test(`has no accessibility problems in the photo tool in ${theme} mode`, async ({ page }) => {
    await openPage(page, "/tools/image-converter");
    if (theme === "dark") await page.getByRole("switch", { name: "Dark mode" }).click();
    await addFiles(page, [photoFile("a.png", testPng()), photoFile("b.heic", testHeic()), photoFile("notes.jpg", new TextEncoder().encode("text"))]);
    await page.getByLabel("Remove hidden photo data").check();
    await expect(page.getByRole("button", { name: "Convert 2 photos" })).toBeEnabled();
    expect(await problemsOn(page)).toEqual([]);
    await page.getByRole("button", { name: "Convert 2 photos" }).click();
    await expect(page.getByText("2 photos are ready")).toBeVisible();
    expect(await problemsOn(page)).toEqual([]);
  });
}

test("opens in light mode, and remembers dark mode without flashing", async ({ page }) => {
  await openPage(page, "/");
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(await background()).toBe("rgb(47, 70, 50)");
  await page.getByRole("switch", { name: "Dark mode" }).click();
  expect(await background()).toBe("rgb(0, 0, 0)");
  await page.reload({ waitUntil: "commit" });
  await page.waitForSelector("body");
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
  expect(await background()).toBe("rgb(0, 0, 0)");
  await expect(page.getByRole("switch", { name: "Dark mode" })).toBeChecked();
});

test("shows all 18 tools, and opens only the finished ones", async ({ page }) => {
  await openPage(page, "/");
  await expect(page.locator("main").getByRole("listitem")).toHaveCount(18);
  await expect(page.locator("main").getByRole("link")).toHaveCount(11);
  await expect(page.getByText("Not ready yet")).toHaveCount(7);
  for (const width of [1280, 960, 700]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await scrollsSideways(page)).toBe(false);
  }
});

test("long file names stay inside the home page panel", async ({ page }) => {
  const name = `${"A very long file name from a scanner ".repeat(5)}final version 2.pdf`;
  await openPage(page, "/");
  await addFiles(page, [pdfFile(name, plainPdf({ pages: 1, label: "A" }))]);
  const remove = page.getByRole("button", { name: "Remove", exact: true });
  for (const width of [1280, 960, 700]) {
    await page.setViewportSize({ width, height: 800 });
    const [text, button] = await Promise.all([page.getByTitle(name).boundingBox(), remove.boundingBox()]);
    expect(text!.x + text!.width).toBeLessThan(button!.x);
    expect(await scrollsSideways(page)).toBe(false);
  }
});

test("a narrow window moves the options below the files", async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 800 });
  await openMerge(page);
  await addFiles(page, [pdfFile("a very long file name that does not fit in one row at all, final version 2.pdf", plainPdf({ pages: 1, label: "A" }))]);
  await expect(page.getByText("1 page", { exact: true })).toBeVisible();
  expect(await scrollsSideways(page)).toBe(false);
  await expect(page.getByText("Zoroarks works on computers only.")).toBeHidden();
});

test("phones and tablets get a message instead of the app", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "Phone emulation needs Chromium");
  for (const device of ["iPhone 15", "Pixel 7", "iPad Pro 11"] as const) {
    const { userAgent, viewport, isMobile, hasTouch } = devices[device];
    const context = await browser.newContext({ userAgent, viewport, isMobile, hasTouch });
    const page = await context.newPage();
    await page.goto("/tools/merge");
    await expect(page.getByText("Zoroarks works on computers only.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Choose PDF files" })).toBeHidden();
    await context.close();
  }
});
