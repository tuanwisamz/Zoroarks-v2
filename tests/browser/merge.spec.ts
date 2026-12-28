import { open, rm, writeFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { describePdf, lockPdf } from "../support/engines";
import { plainPdf, richPdf } from "../support/make-pdf";
import { addFiles, downloadBytes, dropFiles, openMerge, openPage, pdfFile, rowNames, rows } from "./helpers";

let complaints: string[] = [];
test.beforeEach(({ page }) => {
  complaints = [];
  page.on("console", (message) => {
    // Firefox adds notes of its own, such as one about older WebAssembly features in the engines.
    const fromFirefox = message.text().startsWith("[JavaScript Warning:");
    if (["warning", "error"].includes(message.type()) && !fromFirefox) complaints.push(message.text());
  });
  page.on("pageerror", (error) => complaints.push(error.message));
});

const one = pdfFile("one.pdf", plainPdf({ pages: 1, label: "One" }));
const two = pdfFile("two.pdf", plainPdf({ pages: 2, label: "Two" }));
const rich = pdfFile("rich.pdf", richPdf({ label: "Rich", value: "Ann" }));

test("merges files in the chosen order and downloads a complete PDF", async ({ page }) => {
  await openMerge(page);
  await addFiles(page, [one, two, rich]);
  await page.getByRole("button", { name: "Move up rich.pdf" }).click();
  await page.getByRole("button", { name: "Move up rich.pdf" }).click();
  expect(await rowNames(page)).toEqual(["rich.pdf", "one.pdf", "two.pdf"]);

  await page.getByRole("button", { name: "Merge 3 PDFs" }).click();
  await expect(page.getByText("Your PDF is ready")).toBeVisible();
  await expect(page.getByRole("button", { name: "Download" })).toBeFocused();
  const { name, bytes } = await downloadBytes(page);
  expect(name).toBe("rich-merged.pdf");
  const result = describePdf(bytes);
  expect(result.pages.map(({ text }) => text)).toEqual(["Rich page 1", "Rich page 2", "Rich page 3", "One page 1", "Two page 1", "Two page 2"]);
  expect(result.pages[0]?.links).toEqual(["https://example.com/", 3, 2]);
  expect(result.bookmarks).toEqual([["Rich start", 1, [["Rich end", 3]]]]);

  // A healthy file that needed a second chance would show up here.
  expect(complaints).toEqual([]);

  await page.getByRole("button", { name: "Start again" }).click();
  await expect(page.getByRole("button", { name: "Choose PDF files" })).toBeFocused();
});

test("takes dropped files, and shows the options only once there are files", async ({ page }) => {
  await openMerge(page);
  const options = page.getByRole("complementary", { name: "Options" });
  await expect(options).toBeHidden();
  await dropFiles(page, [one, two]);
  await expect(options).toBeVisible();
  await expect(page.getByRole("button", { name: "Merge 2 PDFs" })).toBeEnabled();
  expect(await rowNames(page)).toEqual(["one.pdf", "two.pdf"]);
});

test("files added on the home page move into the tool that opens", async ({ page }) => {
  await openPage(page, "/");
  await dropFiles(page, [two]);
  await expect(page.getByRole("heading", { name: "Now choose a tool below" })).toBeVisible();
  await addFiles(page, [one]);
  await expect(page.getByRole("list", { name: "Files you added" }).getByRole("listitem")).toHaveCount(2);
  await page.getByRole("link", { name: "Merge" }).click();
  await expect(page.getByRole("button", { name: "Merge 2 PDFs" })).toBeEnabled();
  expect(await rowNames(page)).toEqual(["two.pdf", "one.pdf"]);

  // They moved, so they must not come back in the next tool.
  await page.getByRole("link", { name: "Zoroarks" }).click();
  await expect(page.getByRole("button", { name: "Choose PDF files" })).toBeVisible();
  await page.getByRole("link", { name: "Merge" }).click();
  await expect(page.getByRole("heading", { name: "Merge PDFs" })).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
});

test("removing all files on the home page starts over", async ({ page }) => {
  await openPage(page, "/");
  await addFiles(page, [one, two]);
  await page.getByRole("button", { name: "Remove all" }).click();
  await expect(page.getByRole("button", { name: "Choose PDF files" })).toBeFocused();
  await page.getByRole("link", { name: "Merge" }).click();
  await expect(page.getByRole("heading", { name: "Merge PDFs" })).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
});

test("asks for the password of a locked file", async ({ page }) => {
  const locked = pdfFile("locked.pdf", lockPdf(plainPdf({ pages: 2, label: "Secret" }), "right"));
  await openMerge(page);
  await addFiles(page, [locked, one]);
  const password = page.getByLabel("Password for locked.pdf");
  await expect(password).toBeVisible();
  await expect(page.getByText("The new file will not be protected by a password.")).toBeVisible();
  // Not unlocked yet, so there is only one file to merge.
  await expect(page.getByRole("button", { name: "Merge PDFs" })).toBeDisabled();

  await password.fill("wrong");
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByText("That password does not open this file.")).toBeVisible();

  await password.fill("right");
  await password.press("Enter");
  await expect(password).toBeHidden();
  await page.getByRole("button", { name: "Merge 2 PDFs" }).click();
  const { bytes } = await downloadBytes(page);
  const result = describePdf(bytes);
  expect(result.locked).toBe(false);
  expect(result.pages.map(({ text }) => text)).toEqual(["Secret page 1", "Secret page 2", "One page 1"]);
});

test("leaves broken and locked files out, and says so", async ({ page }) => {
  await openMerge(page);
  await addFiles(page, [
    one,
    pdfFile("broken.pdf", new TextEncoder().encode("%PDF-1.7\n" + "broken ".repeat(500))),
    pdfFile("notes.pdf", new TextEncoder().encode("Only text")),
    pdfFile("empty.pdf", new Uint8Array()),
    pdfFile("locked.pdf", lockPdf(plainPdf({ pages: 1, label: "L" }), "x")),
    two,
  ]);
  await expect(rows(page).filter({ hasText: "broken.pdf" })).toContainText("This PDF is damaged and cannot be read.");
  await expect(rows(page).filter({ hasText: "notes.pdf" })).toContainText("This is not a PDF.");
  await expect(rows(page).filter({ hasText: "empty.pdf" })).toContainText("This file is empty.");
  await expect(page.getByText("4 files will be left out.")).toBeVisible();
  await page.getByRole("button", { name: "Merge 2 PDFs" }).click();
  await expect(page.getByText("Left out")).toHaveCount(4);
  const { bytes } = await downloadBytes(page);
  expect(describePdf(bytes).pages.map(({ text }) => text)).toEqual(["One page 1", "Two page 1", "Two page 2"]);
});

test("says so when a file changes on disk before the merge", async ({ page }, testInfo) => {
  const path = testInfo.outputPath("draft.pdf");
  await writeFile(path, plainPdf({ pages: 1, label: "Draft" }));
  await openMerge(page);
  await addFiles(page, [path]);
  await expect(page.getByText("1 page", { exact: true })).toBeVisible();
  await addFiles(page, [two]);
  await expect(page.getByRole("button", { name: "Merge 2 PDFs" })).toBeEnabled();
  await writeFile(path, "This is something else now, and it is not a PDF.");
  await page.getByRole("button", { name: "Merge 2 PDFs" }).click();
  await expect(rows(page).first()).toContainText(/can no longer be read|damaged/);
  await expect(page.getByText("Your PDF is ready")).toBeHidden();
});

test("asks before it opens a file above 500 MB", async ({ page }, testInfo) => {
  const path = testInfo.outputPath("huge.pdf");
  const file = await open(path, "w");
  await file.write("%PDF-1.7\n");
  await file.truncate(501 * 1024 * 1024);
  await file.close();
  await openMerge(page);
  await addFiles(page, [path]);
  await expect(rows(page).first()).toContainText("may be too large for the browser");
  expect(page.workers()).toHaveLength(0);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(rows(page).first()).toContainText("Checking");
  await expect.poll(() => page.workers().length).toBe(1);
  await page.getByRole("button", { name: "Remove huge.pdf" }).click();
  await expect.poll(() => page.workers().length).toBe(0);
  await addFiles(page, [path]);
  await rows(page).first().getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Choose PDF files" })).toBeVisible();
  await rm(path);
});

test("works with the keyboard alone, including reordering", async ({ page }) => {
  await openMerge(page);
  await addFiles(page, [one, two, rich]);
  await expect(page.getByRole("button", { name: "Merge 3 PDFs" })).toBeEnabled();
  // The drag library starts to listen for arrow keys a moment after Space. Nobody types faster than this.
  const betweenKeys = 60;
  const handle = page.getByRole("button", { name: "Move one.pdf", exact: true });
  await handle.focus();
  await page.keyboard.press("Space");
  await expect(page.getByText("Picked up one.pdf, position 1 of 3.")).toBeAttached();
  await page.waitForTimeout(betweenKeys);
  await page.keyboard.press("ArrowDown");
  await expect(page.getByText("one.pdf is over position 2 of 3.")).toBeAttached();
  await page.keyboard.press("Space");
  await expect.poll(() => rowNames(page)).toEqual(["two.pdf", "one.pdf", "rich.pdf"]);

  await page.keyboard.press("Space");
  await expect(page.getByText("Picked up one.pdf, position 2 of 3.")).toBeAttached();
  await page.waitForTimeout(betweenKeys);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect.poll(() => rowNames(page)).toEqual(["two.pdf", "one.pdf", "rich.pdf"]);

  // Removing a file must not lose the keyboard position.
  await page.getByRole("button", { name: "Remove one.pdf" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Remove rich.pdf" })).toBeFocused();

  await page.getByRole("button", { name: "Merge 2 PDFs" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Download" })).toBeFocused();
});

test("reorders by dragging the handle", async ({ page }) => {
  await openMerge(page);
  await addFiles(page, [one, two, rich]);
  await expect(page.getByRole("button", { name: "Merge 3 PDFs" })).toBeEnabled();
  const from = await page.getByRole("button", { name: "Move one.pdf", exact: true }).boundingBox();
  const to = await page.getByRole("button", { name: "Move rich.pdf", exact: true }).boundingBox();
  if (!from || !to) throw new Error("Handles are missing");
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(to.x + 20, to.y + 24, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => rowNames(page)).toEqual(["two.pdf", "rich.pdf", "one.pdf"]);
});

test("sends nothing to other addresses, and the browser would block it", async ({ page }) => {
  const outside: string[] = [];
  page.context().on("request", (request) => {
    const { protocol, hostname } = new URL(request.url());
    if (protocol.startsWith("http") && hostname !== "127.0.0.1") outside.push(request.url());
  });
  await openMerge(page);
  await addFiles(page, [rich, two]);
  await page.getByRole("button", { name: "Merge 2 PDFs" }).click();
  await downloadBytes(page);
  expect(outside).toEqual([]);

  const attempt = await page.evaluate(() => fetch("https://example.com/").then(() => "allowed", () => "blocked"));
  expect(attempt).toBe("blocked");
  // LibreOffice will need this in Phase 4.
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
});
