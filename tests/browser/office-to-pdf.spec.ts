import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";
import { describePdf } from "../support/engines";
import { makeDocx, makePptx, makeXlsx, officeSample } from "../support/make-office";
import { addFiles, downloadBytes, openPage, photoFile, rows, watchComplaints } from "./helpers";

// LibreOffice is large. It has to start for every file, which takes a while on a busy computer.
test.setTimeout(150_000);
const finished = { timeout: 90_000 };
const wordFile = (name: string, bytes: Uint8Array) => photoFile(name, bytes);

const tools = {
  "word-to-pdf": {
    file: async () => wordFile("Letter 2026.docx", await makeDocx(["Dear reader", "Second page"], { ownPages: true })),
    texts: ["Dear reader", "Second page"],
  },
  "powerpoint-to-pdf": {
    file: async () => wordFile("Letter 2026.pptx", await makePptx([{ text: "First slide" }, { text: "Not shown", hidden: true }, { text: "Third slide" }])),
    texts: ["First slide", "Third slide"],
  },
  "excel-to-pdf": {
    file: async () => wordFile("Letter 2026.xlsx", await makeXlsx([{ columns: 4, rows: 3 }, { columns: 2, rows: 2 }])),
    texts: ["3003", "2001"],
  },
} as const;

const openTool = (page: Page, tool: keyof typeof tools) => openPage(page, `/tools/${tool}`);
const convert = (page: Page) => page.getByRole("button", { name: "Convert to PDF" }).click();
const isReady = (page: Page) => expect(page.getByText("Your PDF is ready")).toBeVisible(finished);
const pagesOf = async (page: Page) => describePdf((await downloadBytes(page)).bytes).pages;

const problemsOn = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
  return violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target).join(", ")}`);
};

for (const [name, { file, texts }] of Object.entries(tools)) {
  const tool = name as keyof typeof tools;
  test(`${tool} makes a PDF that opens, without help from outside`, async ({ page }) => {
    const complaints = watchComplaints(page);
    const asked: string[] = [];
    page.context().on("request", (request) => void asked.push(request.url()));
    await openTool(page, tool);
    await addFiles(page, [await file()]);
    await expect(page.getByRole("button", { name: "Convert to PDF" })).toBeEnabled();
    expect(await problemsOn(page)).toEqual([]);
    // The engine is large, so it waits until there is work.
    expect(asked.filter((address) => address.includes("soffice"))).toEqual([]);
    await convert(page);
    await isReady(page);
    await expect.poll(() => page.workers().length).toBe(0);
    if (tool === "powerpoint-to-pdf") await expect(page.getByText("1 hidden slide was left out.")).toBeVisible();

    const { name: saved, bytes } = await downloadBytes(page);
    expect(saved).toBe("Letter 2026.pdf");
    const { pages, repaired } = describePdf(bytes);
    expect(repaired).toBe(false);
    expect(pages).toHaveLength(2);
    texts.forEach((text, index) => expect(pages[index]!.text).toContain(text));

    await page.getByRole("switch", { name: "Dark mode" }).click();
    expect(await problemsOn(page)).toEqual([]);
    for (const width of [960, 700]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
    }
    expect(asked.filter((address) => address.startsWith("http") && new URL(address).hostname !== "127.0.0.1")).toEqual([]);
    expect(complaints).toEqual([]);
  });
}

test("converts the old formats, and says which font was replaced", async ({ page }) => {
  await openTool(page, "word-to-pdf");
  await addFiles(page, [wordFile("letter.doc", officeSample("letter.doc"))]);
  await convert(page);
  await isReady(page);
  await expect(page.getByText("A font was replaced.")).toBeVisible();
  await expect(page.getByText(/^Verdana became DejaVu Sans\./)).toBeVisible();
  expect((await pagesOf(page)).length).toBeGreaterThan(0);

  await openTool(page, "powerpoint-to-pdf");
  await addFiles(page, [wordFile("slides.ppt", officeSample("slides.ppt"))]);
  await convert(page);
  await isReady(page);
  expect(await pagesOf(page)).toHaveLength(2);
});

test("wide sheets come out the way that was chosen", async ({ page }) => {
  const wide = wordFile("wide.xlsx", await makeXlsx([{ columns: 20, rows: 60 }]));
  const results: Record<string, Awaited<ReturnType<typeof pagesOf>>> = {};
  await openTool(page, "excel-to-pdf");
  for (const mode of ["Fit all columns on the page", "Same as Excel prints it", "Each sheet on one page"]) {
    await addFiles(page, [wide]);
    await page.getByRole("radio", { name: mode }).check();
    await convert(page);
    await isReady(page);
    results[mode] = await pagesOf(page);
    await page.getByRole("button", { name: "Start again" }).click();
  }
  const [fitted, asExcel, onePage] = Object.values(results) as [typeof results[string], typeof results[string], typeof results[string]];
  const isSideways = ({ bounds: [left, top, right, bottom] }: (typeof fitted)[number]) => right - left > bottom - top;
  // The first and the last column share a page, and the page is turned.
  expect(fitted[0]!.text).toContain("2000");
  expect(fitted[0]!.text).toContain("2019");
  expect(isSideways(fitted[0]!)).toBe(true);
  expect(asExcel.length).toBeGreaterThan(fitted.length);
  expect(asExcel[0]!.text).not.toContain("2019");
  expect(onePage).toHaveLength(1);
  expect(onePage[0]!.text).toContain("60019");
});

test("opens a locked file, and never shows its password", async ({ page }) => {
  await openTool(page, "word-to-pdf");
  await addFiles(page, [wordFile("locked.docx", officeSample("locked.docx")), wordFile("old.doc", officeSample("locked.doc"))]);
  await expect(page.getByText("This file is locked.")).toBeVisible();
  await expect(rows(page).last()).toContainText("password");
  expect(await problemsOn(page)).toEqual([]);
  await page.getByLabel("Password for locked.docx").fill("wrong");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText("That password does not open this file.")).toBeVisible(finished);
  await page.getByLabel("Password for locked.docx").fill("p4ss-word");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByRole("button", { name: "Convert to PDF" })).toBeEnabled(finished);
  await convert(page);
  await isReady(page);
  expect(page.url()).not.toContain("p4ss");
  expect(await page.content()).not.toContain("p4ss-word");
  expect((await pagesOf(page))[0]!.text).toContain("Secret letter");
});

test("files that cannot be used do not stop the others, and all come in one ZIP", async ({ page }) => {
  const docx = await makeDocx(["Words"]);
  await openTool(page, "word-to-pdf");
  await addFiles(page, [
    wordFile("a.docx", docx),
    wordFile("cut.docx", (await makeDocx(Array.from({ length: 50 }, (_, index) => `Line ${index}`))).slice(0, 900)),
    wordFile("sheet.docx", await makeXlsx([{ columns: 1, rows: 1 }])),
    wordFile("a.docx", docx),
  ]);
  await expect(rows(page).nth(1)).toContainText("damaged");
  await expect(rows(page).nth(2)).toContainText("This is not a Word document.");
  await page.getByRole("button", { name: "Convert 2 Word documents" }).click();
  await expect(page.getByText("2 PDFs are ready")).toBeVisible(finished);
  const { bytes } = await downloadBytes(page, "Download all as ZIP");
  const zip = await JSZip.loadAsync(bytes);
  expect(Object.keys(zip.files)).toEqual(["a.pdf", "a (1).pdf"]);
  expect(describePdf(await zip.file("a (1).pdf")!.async("uint8array")).pages[0]!.text).toBe("Words");
});

test("warns about letters that no font here has", async ({ page }) => {
  await openTool(page, "word-to-pdf");
  await addFiles(page, [wordFile("letters.docx", await makeDocx(["Plain words", "你好世界"], { ownPages: true, font: "Arial" }))]);
  await convert(page);
  await isReady(page);
  await expect(page.getByText("Page 2 has letters that could not be drawn.")).toBeVisible();
  expect(await problemsOn(page)).toEqual([]);
});

test("cancel stops LibreOffice with all its helpers, and keeps the files", async ({ page }) => {
  await openTool(page, "word-to-pdf");
  await addFiles(page, [wordFile("long.docx", await makeDocx(Array.from({ length: 400 }, (_, index) => `Page ${index}`), { ownPages: true }))]);
  await convert(page);
  await expect(page.getByRole("progressbar")).toBeVisible();
  await expect.poll(() => page.workers().length, finished).toBeGreaterThan(0);
  await page.waitForTimeout(2_000);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Convert to PDF" })).toBeEnabled();
  await expect.poll(() => page.workers().length).toBe(0);
  await expect(rows(page)).toHaveCount(1);
  // Nothing is left behind that would get in the way of the next try.
  await convert(page);
  await isReady(page);
  expect(await pagesOf(page)).toHaveLength(400);
});

test("5 files in a row all come out right, and leave nothing behind", async ({ page }) => {
  test.setTimeout(240_000);
  await openTool(page, "word-to-pdf");
  for (let job = 1; job <= 5; job++) {
    await addFiles(page, [wordFile(`${job}.docx`, await makeDocx([`File ${job}`]))]);
    await convert(page);
    await isReady(page);
    expect((await pagesOf(page)).map(({ text }) => text)).toEqual([`File ${job}`]);
    await expect.poll(() => page.workers().length).toBe(0);
    await page.getByRole("button", { name: "Start again" }).click();
  }
});

test("fonts of the computer are only used after a clear yes", async ({ page, browserName, context }) => {
  await openTool(page, "word-to-pdf");
  await addFiles(page, [wordFile("letter.docx", await makeDocx(["Words"], { font: "Verdana" }))]);
  const choice = page.getByRole("checkbox", { name: "Use fonts from this computer" });
  if (browserName === "firefox") {
    await expect(page.getByText("In Chrome and Edge, this tool can use the fonts of your computer instead.")).toBeVisible();
    await expect(choice).toHaveCount(0);
    return;
  }
  await expect(choice).not.toBeChecked();
  await context.grantPermissions([]);
  await choice.click();
  await expect(page.getByText("The browser did not share your fonts.")).toBeVisible();
  await expect(choice).not.toBeChecked();
  expect(await problemsOn(page)).toEqual([]);

  await context.grantPermissions(["local-fonts"]);
  await choice.click();
  await expect(choice).toBeChecked();
  await convert(page);
  await isReady(page);
  // Only a computer with Verdana can use it.
  const has = await page.evaluate(async () => {
    const { queryLocalFonts } = window as unknown as { queryLocalFonts: () => Promise<{ family: string }[]> };
    return (await queryLocalFonts()).some(({ family }) => family === "Verdana");
  });
  await expect(page.getByText("A font was replaced.")).toHaveCount(has ? 0 : 1);
});
