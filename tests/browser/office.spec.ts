import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";
import { lockPdf } from "../support/engines";
import { plainPdf, reportPdf, scanPdf } from "../support/make-pdf";
import { cellsOf, openOffice, wordsIn } from "../support/office";
import { addFiles, downloadBytes, openPage, pdfFile, rows, watchComplaints } from "./helpers";

// Python has to start for every file, which takes a few seconds on a busy computer.
test.setTimeout(90_000);
const finished = { timeout: 45_000 };

const tools = {
  "pdf-to-word": {
    button: "Convert to Word",
    ready: "Your Word document is ready",
    ending: "docx",
    facts: /^2 pages, /,
    check: async (bytes: Uint8Array) => {
      const words = wordsIn(await (await openOffice(bytes)).read("word/document.xml"));
      expect(words).toEqual(expect.arrayContaining(["Quarterly report", "1,200.50", "The next quarter looks calm."]));
    },
  },
  "pdf-to-powerpoint": {
    button: "Convert to PowerPoint",
    ready: "Your presentation is ready",
    ending: "pptx",
    facts: /^2 slides, /,
    check: async (bytes: Uint8Array) => {
      const file = await openOffice(bytes);
      expect(file.parts("ppt/slides/slide")).toHaveLength(2);
      expect(wordsIn(await file.read("ppt/slides/slide2.xml"))).toContain("Outlook");
    },
  },
  "pdf-to-excel": {
    button: "Convert to Excel",
    ready: "Your workbook is ready",
    ending: "xlsx",
    facts: /^1 table, /,
    check: async (bytes: Uint8Array) => expect(await cellsOf(bytes)).toMatchObject({ A1: "Region", C2: 1200.5 }),
  },
  "pdf-to-markdown": {
    button: "Convert to Markdown",
    ready: "Your Markdown file is ready",
    ending: "md",
    facts: /^\d+ bytes$/,
    check: async (bytes: Uint8Array) => expect(new TextDecoder().decode(bytes)).toContain("| North | 12 | 1,200.50 | +12.5% |"),
  },
} as const;

const openTool = (page: Page, tool: keyof typeof tools) => openPage(page, `/tools/${tool}`);

const problemsOn = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"]).analyze();
  return violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target).join(", ")}`);
};

for (const [tool, { button, ready, ending, facts, check }] of Object.entries(tools)) {
  test(`${tool} makes a file that opens, without help from outside`, async ({ page }) => {
    const complaints = watchComplaints(page);
    const asked: string[] = [];
    page.context().on("request", (request) => void asked.push(request.url()));
    await openTool(page, tool as keyof typeof tools);
    await addFiles(page, [pdfFile("Report 2026.pdf", reportPdf())]);
    expect(await problemsOn(page)).toEqual([]);
    await page.getByRole("button", { name: button }).click();
    await expect(page.getByText(ready)).toBeVisible(finished);
    await expect(page.getByText(facts)).toBeVisible();
    await expect.poll(() => page.workers().length).toBe(0);
    const { name, bytes } = await downloadBytes(page);
    expect(name).toBe(`Report 2026.${ending}`);
    await check(bytes);

    await page.getByRole("switch", { name: "Dark mode" }).click();
    expect(await problemsOn(page)).toEqual([]);
    for (const width of [960, 700]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
    }
    expect(asked.filter((address) => address.startsWith("http") && new URL(address).hostname !== "127.0.0.1")).toEqual([]);
    // Only the packages of this tool are loaded. Firefox does not report what a worker asks for.
    const packages = ["python_docx", "python_pptx", "openpyxl"].filter((part) => asked.some((address) => address.includes(part)));
    expect(packages.length).toBeLessThanOrEqual(1);
    expect(complaints).toEqual([]);
  });
}

test("says that a PDF is a scan before the work starts", async ({ page }) => {
  await openTool(page, "pdf-to-word");
  await addFiles(page, [pdfFile("scan.pdf", scanPdf({ pages: 2 })), pdfFile("half.pdf", scanPdf({ pages: 2, textPage: "Words" }))]);
  await expect(rows(page).first()).toContainText("This PDF is a scan. It holds pictures of pages, but no real text.");
  await expect(rows(page).last()).toContainText("Some pages of this PDF are scans, without real text.");
  await expect(page.getByText("1 file will be left out.")).toBeVisible();
  expect(await problemsOn(page)).toEqual([]);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("button", { name: "Convert 2 PDFs" })).toBeEnabled();
  await page.getByRole("button", { name: "Convert 2 PDFs" }).click();
  await expect(page.getByText("2 Word documents are ready")).toBeVisible(finished);

  // Tables and Markdown need text, so there is nothing to start.
  for (const tool of ["pdf-to-excel", "pdf-to-markdown"] as const) {
    await openTool(page, tool);
    await addFiles(page, [pdfFile("scan.pdf", scanPdf({ pages: 2 }))]);
    await expect(rows(page).first()).toContainText("This tool cannot read words in pictures.");
    await expect(page.getByRole("button", { name: tools[tool].button })).toBeDisabled();
  }
});

test("explains what happened to scans that a scanner program already read", async ({ page }) => {
  await openTool(page, "pdf-to-word");
  await addFiles(page, [pdfFile("scan.pdf", scanPdf({ pages: 2, hidden: "Words from the scanner" }))]);
  await page.getByRole("button", { name: "Convert to Word" }).click();
  await expect(page.getByText("Pages 1 and 2 are scans.")).toBeVisible(finished);
  expect(await problemsOn(page)).toEqual([]);
});

test("one PDF without tables does not stop the others, and all come in one ZIP", async ({ page }) => {
  await openTool(page, "pdf-to-excel");
  await addFiles(page, [
    pdfFile("a.pdf", reportPdf()),
    pdfFile("letter.pdf", plainPdf({ pages: 1, label: "Letter" })),
    pdfFile("broken.pdf", new TextEncoder().encode("%PDF-1.7\n" + "broken ".repeat(500))),
    pdfFile("a.pdf", reportPdf()),
  ]);
  await expect(rows(page).nth(2)).toContainText("This PDF is damaged and cannot be read.");
  await page.getByRole("radio", { name: "All tables on one sheet" }).check();
  await page.getByRole("button", { name: "Convert 3 PDFs" }).click();
  await expect(page.getByText("2 workbooks are ready")).toBeVisible(finished);
  await expect(page.getByText("No tables were found in this PDF.")).toBeVisible();
  const { name, bytes } = await downloadBytes(page, "Download all as ZIP");
  expect(name).toBe("workbooks.zip");
  const zip = await JSZip.loadAsync(bytes);
  expect(Object.keys(zip.files)).toEqual(["a.xlsx", "a (1).xlsx"]);
  expect(await cellsOf(await zip.file("a.xlsx")!.async("uint8array"))).toMatchObject({ A1: "Page 1", A2: "Region" });
});

test("a PDF without tables goes back to the list with a clear message", async ({ page }) => {
  await openTool(page, "pdf-to-excel");
  await addFiles(page, [pdfFile("letter.pdf", plainPdf({ pages: 1, label: "Letter" }))]);
  await page.getByRole("button", { name: "Convert to Excel" }).click();
  await expect(rows(page).first()).toContainText("No tables were found in this PDF.", finished);
});

test("opens a locked PDF, and never shows its password", async ({ page }) => {
  await openTool(page, "pdf-to-markdown");
  await addFiles(page, [pdfFile("locked.pdf", lockPdf(plainPdf({ pages: 1, label: "Secret" }), "p4ss-word"))]);
  await expect(page.getByText("The new file will not be protected by a password.")).toBeVisible();
  await page.getByLabel("Password for locked.pdf").fill("p4ss-word");
  await page.getByRole("button", { name: "Unlock" }).click();
  await page.getByRole("button", { name: "Convert to Markdown" }).click();
  await expect(page.getByText("Your Markdown file is ready")).toBeVisible(finished);
  expect(page.url()).not.toContain("p4ss");
  expect(await page.content()).not.toContain("p4ss-word");
  const { bytes } = await downloadBytes(page);
  expect(new TextDecoder().decode(bytes)).toContain("Secret page 1");
});

test("cancel stops Python and keeps the files", async ({ page }) => {
  await openTool(page, "pdf-to-word");
  await addFiles(page, [pdfFile("long.pdf", plainPdf({ pages: 600, label: "Long" }))]);
  await page.getByRole("button", { name: "Convert to Word" }).click();
  await expect(page.getByRole("progressbar", { name: "Making the new file" })).toBeVisible(finished);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Convert to Word" })).toBeEnabled();
  await expect.poll(() => page.workers().length).toBe(0);
  await expect(rows(page)).toHaveCount(1);
});

test("5 files in a row all come out right, and leave no Python behind", async ({ page }) => {
  test.setTimeout(180_000);
  await openTool(page, "pdf-to-markdown");
  for (let job = 1; job <= 5; job++) {
    await addFiles(page, [pdfFile(`${job}.pdf`, plainPdf({ pages: 3, label: `File ${job}` }))]);
    await page.getByRole("button", { name: "Convert to Markdown" }).click();
    await expect(page.getByText("Your Markdown file is ready")).toBeVisible(finished);
    const { name, bytes } = await downloadBytes(page);
    expect(name).toBe(`${job}.md`);
    expect(new TextDecoder().decode(bytes)).toContain(`File ${job} page 3`);
    await expect.poll(() => page.workers().length).toBe(0);
    await page.getByRole("button", { name: "Start again" }).click();
  }
});
