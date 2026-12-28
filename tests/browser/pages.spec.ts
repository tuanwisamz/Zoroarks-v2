import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";
import { readFile } from "node:fs/promises";
import { describePdf, everythingIn, findText, lockPdf } from "../support/engines";
import { plainPdf, richPdf } from "../support/make-pdf";
import { addFiles, downloadBytes, dropFiles, openPage, pdfFile } from "./helpers";

let complaints: string[] = [];
test.beforeEach(({ page }) => {
  complaints = [];
  page.on("console", (message) => {
    const fromFirefox = message.text().startsWith("[JavaScript Warning:");
    if (["warning", "error"].includes(message.type()) && !fromFirefox) complaints.push(message.text());
  });
  page.on("pageerror", (error) => complaints.push(error.message));
});
test.afterEach(() => expect(complaints).toEqual([]));
/** The engine writes notes about a damaged file. They are expected there, and nowhere else. */
const ignoreNotesAboutDamage = () => (complaints = complaints.filter((text) => !/syntax error|format error|repair/.test(text)));

const report = pdfFile("report.pdf", plainPdf({ pages: 6, label: "R" }));
const other = pdfFile("other.pdf", plainPdf({ pages: 2, label: "O" }));

async function openTool(page: Page, tool: string, files = [report]) {
  await openPage(page, `/tools/${tool}`);
  await addFiles(page, files);
}
const tile = (page: Page, number: number) => page.getByRole("option", { name: new RegExp(`^Page ${number}(,| |$)`) });
const texts = (bytes: Uint8Array) => describePdf(bytes).pages.map(({ text }) => text);
const pagesOf = (label: string, ...numbers: number[]) => numbers.map((number) => `${label} page ${number}`);
const drawn = (page: Page) => page.locator("canvas[data-drawn=true]");

async function finish(page: Page, button: string | RegExp) {
  await page.getByRole("button", { name: button }).click();
  await expect(page.getByText("Your PDF is ready")).toBeVisible();
  await expect(page.getByRole("button", { name: "Download" })).toBeFocused();
  return downloadBytes(page);
}

async function moveLastPageFirst(page: Page) {
  await page.getByLabel("Page", { exact: true }).fill("6");
  await page.getByLabel("To position").fill("1");
  await page.getByLabel("To position").press("Enter");
}

async function trimLeft(page: Page) {
  await page.getByRole("button", { name: "Left edge" }).focus();
  await page.keyboard.press("Shift+ArrowRight");
}

async function zipFiles(page: Page) {
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download all as ZIP" }).click()]);
  const zip = await JSZip.loadAsync(await readFile(await download.path()));
  const files = await Promise.all(Object.values(zip.files).map(async (file) => [file.name, await file.async("uint8array")] as const));
  return { name: download.suggestedFilename(), files };
}

test("removes the chosen pages, and nothing of them stays in the file", async ({ page }) => {
  const rich = pdfFile("rich.pdf", richPdf({ label: "A", value: "PRIVATE" }));
  await openTool(page, "remove-pages", [rich]);
  await expect(drawn(page)).toHaveCount(3);
  await expect(page.getByText("Choose at least one page.")).toBeVisible();
  await tile(page, 2).click();
  await expect(tile(page, 2)).toContainText("Will be removed");
  await expect(page.getByText("1 of 3 pages selected")).toBeVisible();
  const { name, bytes } = await finish(page, "Remove 1 page");
  expect(name).toBe("rich-pages-removed.pdf");
  expect(texts(bytes)).toEqual(pagesOf("A", 1, 3));
  expect(everythingIn(bytes)).not.toMatch(/PRIVATE|A page 2/);
  // Previews give their memory back too.
  expect(page.workers()).toHaveLength(0);
});

test("cannot remove every page", async ({ page }) => {
  await openTool(page, "remove-pages");
  await page.getByRole("button", { name: "Select all" }).click();
  await expect(page.getByText("Keep at least one page.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove 6 pages" })).toBeDisabled();
  await page.getByRole("button", { name: "Clear selection" }).click();
  await expect(page.getByText("0 of 6 pages selected")).toBeVisible();
});

test("extracts pages with the keyboard alone", async ({ page }) => {
  await openTool(page, "extract-pages");
  await tile(page, 1).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tile(page, 2)).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("End");
  await page.keyboard.press("Space");
  await expect(page.getByText("3 of 6 pages selected")).toBeVisible();
  await page.getByRole("button", { name: "Extract 3 pages" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Download" })).toBeFocused();
  const { name, bytes } = await downloadBytes(page);
  expect(name).toBe("report-extracted.pdf");
  expect(texts(bytes)).toEqual(pagesOf("R", 2, 3, 6));
});

test("chooses a row of pages with Shift", async ({ page }) => {
  await openTool(page, "extract-pages");
  await tile(page, 2).click();
  await tile(page, 5).click({ modifiers: ["Shift"] });
  await tile(page, 3).click();
  await expect(page.getByRole("button", { name: "Extract 3 pages" })).toBeEnabled();
  expect(texts((await finish(page, "Extract 3 pages")).bytes)).toEqual(pagesOf("R", 2, 4, 5));
});

test("opens one PDF at a time, and says so", async ({ page }) => {
  await openPage(page, "/");
  await dropFiles(page, [report, other]);
  await page.getByRole("link", { name: "Extract pages" }).click();
  await expect(page.getByText("The other file was not opened.")).toBeVisible();
  await tile(page, 1).click();
  await addFiles(page, [other]);
  await expect(page.getByText("0 of 2 pages selected")).toBeVisible();
  await expect(page.getByText("The other file was not opened.")).toBeHidden();
});

const order = (page: Page) =>
  page.getByRole("list", { name: "Pages in their new order" }).getByRole("listitem").evaluateAll((items) => items.map((item) => Number(item.textContent)));

test("reorders pages by dragging, and Escape puts them back", async ({ page }) => {
  await openTool(page, "reorder-pages");
  await expect(drawn(page).first()).toBeVisible();
  const box = async (number: number) => (await page.getByRole("listitem").filter({ has: page.getByRole("button", { name: `Move page ${number}`, exact: true }) }).boundingBox())!;
  const drag = async (from: number, to: number) => {
    const [start, end] = [await box(from), await box(to)];
    await page.mouse.move(start.x + start.width / 2, start.y + 100);
    await page.mouse.down();
    await page.mouse.move(end.x + end.width - 12, end.y + 100, { steps: 6 });
    await expect(page.getByTestId("landing-line")).toBeVisible();
  };
  await drag(1, 3);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await order(page)).toEqual([1, 2, 3, 4, 5, 6]);
  await expect(page.getByText("Move at least one page.")).toBeVisible();

  await drag(1, 3);
  await page.mouse.up();
  expect(await order(page)).toEqual([2, 3, 1, 4, 5, 6]);
  await expect(page.getByRole("button", { name: "Move page 1", exact: true })).toBeFocused();
  const { name, bytes } = await finish(page, "Save new order");
  expect(name).toBe("report-reordered.pdf");
  expect(texts(bytes)).toEqual(pagesOf("R", 2, 3, 1, 4, 5, 6));
});

test("reorders pages with the keyboard and by typing numbers", async ({ page }) => {
  await openTool(page, "reorder-pages");
  await page.getByRole("button", { name: "Move page 1", exact: true }).focus();
  await page.keyboard.press("Space");
  await expect(page.getByText("Picked up page 1, position 1 of 6.")).toBeAttached();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("Page 1 would land at position 3 of 6.")).toBeAttached();
  await page.keyboard.press("Space");
  expect(await order(page)).toEqual([2, 3, 1, 4, 5, 6]);
  await expect(page.getByRole("button", { name: "Move page 1", exact: true })).toBeFocused();

  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(page.getByText("Move cancelled. Page 1 is back at position 3.")).toBeAttached();
  expect(await order(page)).toEqual([2, 3, 1, 4, 5, 6]);

  await page.getByLabel("Page", { exact: true }).fill("6");
  await page.getByLabel("To position").fill("9");
  await expect(page.getByRole("button", { name: "Move", exact: true })).toBeDisabled();
  await page.getByLabel("To position").fill("1");
  await page.getByLabel("To position").press("Enter");
  expect(await order(page)).toEqual([6, 2, 3, 1, 4, 5]);
  await page.getByRole("button", { name: "Original order" }).click();
  expect(await order(page)).toEqual([1, 2, 3, 4, 5, 6]);
});

const widths = (bytes: Uint8Array) => describePdf(bytes).pages.map(({ bounds }) => Math.round((bounds[2] ?? 0) - (bounds[0] ?? 0)));

test("turns chosen pages of one PDF", async ({ page }) => {
  await openTool(page, "rotate");
  await tile(page, 2).click();
  await page.getByRole("button", { name: "Turn right" }).click();
  await expect(page.getByRole("option", { name: "Page 2, turned right" })).toBeVisible();
  await page.getByRole("button", { name: "Clear selection" }).click();
  await page.getByRole("button", { name: "Turn left" }).click();
  await expect(page.getByRole("option", { name: "Page 1, turned left" })).toBeVisible();
  const { name, bytes } = await finish(page, "Rotate PDF");
  expect(name).toBe("report-rotated.pdf");
  // Page 2 went right and left again.
  expect(widths(bytes)).toEqual([792, 612, 792, 792, 792, 792]);
});

test("turns several whole PDFs and packs them into one ZIP", async ({ page }) => {
  await openTool(page, "rotate", [report, other, report]);
  await page.getByLabel("To the left").check();
  await page.getByRole("button", { name: "Rotate 3 PDFs" }).click();
  await expect(page.getByText("3 PDFs are ready")).toBeVisible();
  await expect(page.getByRole("button", { name: "Download all as ZIP" })).toBeFocused();
  const { name, files } = await zipFiles(page);
  expect(name).toBe("rotated-pdfs.zip");
  expect(files.map(([file]) => file)).toEqual(["report-rotated.pdf", "other-rotated.pdf", "report-rotated (1).pdf"]);
  expect(widths(files[1]![1])).toEqual([792, 792]);
});

test("crops with the mouse and the keyboard", async ({ page }) => {
  await openTool(page, "crop");
  await expect(page.getByText("Cropping only hides content.")).toBeVisible();
  const corner = page.getByRole("button", { name: "Bottom right corner" });
  await expect(corner).toBeVisible();
  const frame = (await page.getByTestId("crop-frame").boundingBox())!;
  const from = (await corner.boundingBox())!;
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x + 20 - frame.width / 2, from.y + 20 - frame.height / 4, { steps: 5 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Left edge" }).focus();
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowRight");
  await expect(page.getByText("Left: 10% trimmed")).toBeAttached();
  const { name, bytes } = await finish(page, "Crop PDF");
  expect(name).toBe("report-cropped.pdf");
  const [left = 0, top = 0, right = 0, bottom = 0] = describePdf(bytes).pages[3]!.bounds;
  expect(Math.abs(right - left - 0.4 * 612)).toBeLessThan(6);
  expect(Math.abs(bottom - top - 0.75 * 792)).toBeLessThan(6);
});

test("crops only the page that is shown", async ({ page }) => {
  await openTool(page, "crop");
  await page.getByRole("option", { name: "Page 2", exact: true }).click();
  await page.getByLabel("Only page 2").check();
  await page.getByRole("button", { name: "Right edge" }).focus();
  for (let press = 0; press < 5; press++) await page.keyboard.press("Shift+ArrowLeft");
  const { bytes } = await finish(page, "Crop PDF");
  expect(widths(bytes)).toEqual([612, 459, 612, 612, 612, 612]);
});

test("splits by page range", async ({ page }) => {
  await openTool(page, "split");
  const ranges = page.getByLabel("Page ranges");
  await expect(page.getByText("Type the pages for each new PDF.")).toBeVisible();
  for (const [text, problem] of [
    ["1-3, x", '"x" is not a page range.'],
    ["3-1", '"3-1" runs backwards.'],
    ["0", "Pages start at 1."],
    ["2-9", "This PDF has only 6 pages."],
  ] as const) {
    await ranges.fill(text);
    await expect(page.getByText(problem)).toBeVisible();
    await expect(page.getByRole("button", { name: "Split PDF" })).toBeDisabled();
  }
  await ranges.fill("1-3, 5");
  await expect(page.getByText(/left out: 4, 6/)).toBeVisible();
  await page.getByRole("button", { name: "Split PDF" }).click();
  await expect(page.getByText("2 PDFs are ready")).toBeVisible();
  const { name, files } = await zipFiles(page);
  expect(name).toBe("report-split.zip");
  expect(files.map(([file, bytes]) => [file, texts(bytes)])).toEqual([
    ["report-pages-1-3.pdf", pagesOf("R", 1, 2, 3)],
    ["report-page-5.pdf", pagesOf("R", 5)],
  ]);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download report-page-5.pdf" }).click()]);
  expect(download.suggestedFilename()).toBe("report-page-5.pdf");
});

test("splits several PDFs every few pages, and a broken one does not stop the rest", async ({ page }) => {
  await openTool(page, "split", [report, pdfFile("broken.pdf", new TextEncoder().encode("%PDF-1.7\n" + "broken ".repeat(500))), other]);
  await page.getByLabel("Every few pages").check();
  await page.getByLabel("Pages in each PDF").fill("4");
  await expect(page.getByText("1 file will be left out.")).toBeVisible();
  await page.getByRole("button", { name: "Split 2 PDFs" }).click();
  await expect(page.getByText("3 PDFs are ready")).toBeVisible();
  const { files } = await zipFiles(page);
  expect(files.map(([file]) => file)).toEqual(["report-pages-1-4.pdf", "report-pages-5-6.pdf", "other-pages-1-2.pdf"]);
  ignoreNotesAboutDamage();
});

test("adds page numbers to a turned page and a normal one", async ({ page }) => {
  await openTool(page, "page-numbers", [report, pdfFile("turned.pdf", plainPdf({ pages: 2, label: "T", rotate: 90 }))]);
  await page.getByLabel("Top right").check({ force: true });
  await page.getByLabel("Large").check();
  await page.getByLabel("First number").fill("");
  await expect(page.getByText("Type the first number.")).toBeVisible();
  await page.getByLabel("First number").fill("41");
  await page.getByRole("button", { name: "Number 2 PDFs" }).click();
  await expect(page.getByText("2 PDFs are ready")).toBeVisible();
  const { files } = await zipFiles(page);
  expect(files.map(([file]) => file)).toEqual(["report-numbered.pdf", "turned-numbered.pdf"]);
  for (const [index, width] of [[0, 612], [1, 792]] as const) {
    const place = findText(files[index]![1], 1, "42")!;
    expect(place.right).toBeGreaterThan(width - 45);
    expect(place.top).toBeLessThan(45);
  }
});

test("a locked PDF opens with its password and shows its pages", async ({ page }) => {
  await openTool(page, "remove-pages", [pdfFile("locked.pdf", lockPdf(plainPdf({ pages: 3, label: "L" }), "right"))]);
  const password = page.getByLabel("Password for locked.pdf");
  await password.fill("wrong");
  await password.press("Enter");
  await expect(page.getByText("That password does not open this file.")).toBeVisible();
  await password.fill("right");
  await password.press("Enter");
  await expect(drawn(page)).toHaveCount(3);
  await tile(page, 1).click();
  const { bytes } = await finish(page, "Remove 1 page");
  expect(describePdf(bytes)).toMatchObject({ locked: false, pages: [{ text: "L page 2" }, { text: "L page 3" }] });
});

test("a damaged file gives a clear message in every tool", async ({ page }) => {
  for (const tool of ["remove-pages", "extract-pages", "reorder-pages", "rotate", "crop", "split", "page-numbers"]) {
    await openTool(page, tool, [pdfFile("broken.pdf", new TextEncoder().encode("%PDF-1.7\n" + "broken ".repeat(500)))]);
    await expect(page.getByText("This PDF is damaged and cannot be read.")).toBeVisible();
  }
  ignoreNotesAboutDamage();
});

test("no tool sends anything to other addresses", async ({ page }) => {
  // Seven tools in one test.
  test.setTimeout(60_000);
  const outside: string[] = [];
  page.context().on("request", (request) => {
    const { protocol, hostname } = new URL(request.url());
    if (protocol.startsWith("http") && hostname !== "127.0.0.1") outside.push(request.url());
  });
  for (const [tool, prepare, button] of [
    ["remove-pages", () => tile(page, 2).click(), "Remove 1 page"],
    ["extract-pages", () => tile(page, 2).click(), "Extract 1 page"],
    ["reorder-pages", () => moveLastPageFirst(page), "Save new order"],
    ["rotate", () => page.getByRole("button", { name: "Turn right" }).click(), "Rotate PDF"],
    ["crop", () => trimLeft(page), "Crop PDF"],
    ["split", () => page.getByLabel("Page ranges").fill("1-2"), "Split PDF"],
    ["page-numbers", async () => {}, "Add page numbers"],
  ] as const) {
    await openTool(page, tool);
    await prepare();
    await finish(page, button);
  }
  expect(outside).toEqual([]);
});

test("previews are drawn in the real colors of the page", async ({ page }) => {
  await openTool(page, "extract-pages");
  await expect(drawn(page).first()).toBeVisible();
  const [paper, ink] = await drawn(page).first().evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    let darkest = 255;
    for (let index = 0; index < data.length; index += 4) darkest = Math.min(darkest, data[index]!);
    return [[...data.slice(0, 4)], darkest];
  });
  expect(paper).toEqual([255, 255, 255, 255]);
  expect(ink).toBeLessThan(90);
});

for (const [tool, prepare] of Object.entries<(page: Page) => Promise<void>>({
  "remove-pages": (page) => tile(page, 2).click(),
  "extract-pages": (page) => tile(page, 2).click(),
  "reorder-pages": (page) => page.getByLabel("Page", { exact: true }).fill("99"),
  rotate: async (page) => {
    await tile(page, 2).click();
    await page.getByRole("button", { name: "Turn right" }).click();
  },
  crop: trimLeft,
  split: (page) => page.getByLabel("Page ranges").fill("9"),
  "page-numbers": (page) => page.getByLabel("First number").fill("x"),
})) {
  test(`${tool} has no accessibility problems and fits in a narrow window`, async ({ page }) => {
    await openTool(page, tool);
    await prepare(page);
    await expect(page.getByRole("complementary", { name: "Options" })).toBeInViewport();
    for (const width of [1280, 960, 700]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
      if (width === 700) break;
      // The start button is the last one in the options panel.
      await expect(page.getByRole("complementary", { name: "Options" }).getByRole("button").last()).toBeInViewport({ ratio: 1 });
    }
    for (const dark of [false, true]) {
      if (dark) await page.getByRole("switch", { name: "Dark mode" }).click();
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
      expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target).join(", ")}`)).toEqual([]);
    }
  });
}
