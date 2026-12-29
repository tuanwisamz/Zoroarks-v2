import { expect, test } from "@playwright/test";
import { describePdf, lockPdf, mupdf } from "../support/engines";
import { plainPdf, richPdf } from "../support/make-pdf";
import { compressPdf } from "@/engines/compress";
import { addFiles, downloadBytes, openPage, pdfFile, rows, watchComplaints } from "./helpers";

/** One page filled by a photo with some noise, much sharper than a screen can show. */
function photoPdf() {
  const [width, height] = [2000, 1500];
  const pixmap = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, width, height], false);
  const dots = pixmap.getPixels();
  let noise = 1;
  for (let at = 0; at < dots.length; at++) dots[at] = 60 + ((at % (width * 3)) / width) * 40 + ((noise = (noise * 48271) % 2147483647) % 30);
  const document = new mupdf.PDFDocument();
  const picture = document.addImage(new mupdf.Image(pixmap.asJPEG(95, false)));
  const resources = document.addObject({ XObject: { P: picture } });
  document.insertPage(-1, document.addPage([0, 0, 576, 432], 0, resources, "q 576 0 0 432 0 0 cm /P Do Q"));
  return document.saveToBuffer("compress").asUint8Array().slice();
}

const healthy = plainPdf({ pages: 3, label: "P" });
const damaged = healthy.slice(0, Buffer.from(healthy).lastIndexOf("xref\n0"));

test("compress makes a PDF smaller and shows by how much", async ({ page }) => {
  const complaints = watchComplaints(page);
  const original = photoPdf();
  await openPage(page, "/tools/compress");
  await addFiles(page, [pdfFile("trip.pdf", original)]);
  await expect(page.getByRole("radio", { name: "Medium" })).toBeChecked();
  await page.getByRole("radio", { name: "High" }).check();
  await page.getByRole("button", { name: "Compress PDF" }).click();
  await expect(page.getByText("Your PDF is ready")).toBeVisible();
  await expect(page.getByText(/1 page, .+, \d+% smaller than/)).toBeVisible();
  const { name, bytes } = await downloadBytes(page);
  expect(name).toBe("trip-compressed.pdf");
  expect(bytes.length).toBeLessThan(original.length / 2);
  expect(describePdf(bytes).pages).toHaveLength(1);
  expect(complaints).toEqual([]);
});

test("compress says when a file cannot get smaller, and still finishes the others", async ({ page }) => {
  await openPage(page, "/tools/compress");
  await addFiles(page, [pdfFile("small.pdf", compressPdf(mupdf, { data: photoPdf() }, "high", () => {}).bytes)]);
  await page.getByRole("button", { name: "Compress PDF" }).click();
  await expect(rows(page).first()).toContainText("This PDF is already about as small as it can get.");
  await addFiles(page, [pdfFile("trip.pdf", photoPdf())]);
  await page.getByRole("button", { name: "Compress PDF" }).click();
  await expect(page.getByText("Your PDF is ready")).toBeVisible();
});

test("repair brings back the pages of a damaged PDF", async ({ page }) => {
  await openPage(page, "/tools/repair");
  await addFiles(page, [pdfFile("report.pdf", damaged)]);
  await expect(rows(page).first()).toContainText("Damaged");
  await page.getByRole("button", { name: "Repair PDF" }).click();
  await expect(page.getByText("3 pages could be recovered.")).toBeVisible();
  const { name, bytes } = await downloadBytes(page);
  expect(name).toBe("report-repaired.pdf");
  const result = describePdf(bytes);
  expect(result.repaired).toBe(false);
  expect(result.pages.map(({ text }) => text)).toEqual(["P page 1", "P page 2", "P page 3"]);
});

test("repair handles healthy, hopeless, locked and headless files together", async ({ page }) => {
  await openPage(page, "/tools/repair");
  await addFiles(page, [
    pdfFile("healthy.pdf", richPdf({ label: "A", value: "Ann" })),
    pdfFile("hopeless.pdf", new TextEncoder().encode("%PDF-1.7\n" + "broken ".repeat(500))),
    pdfFile("headless.pdf", healthy.slice(9)),
    pdfFile("locked.pdf", lockPdf(plainPdf({ pages: 2, label: "L" }), "right")),
    pdfFile("notes.pdf", new TextEncoder().encode("Only text")),
  ]);
  await expect(rows(page).filter({ hasText: "notes.pdf" })).toContainText("This is not a PDF.");
  await page.getByLabel("Password for locked.pdf").fill("right");
  await page.getByRole("button", { name: "Unlock" }).click();
  await page.getByRole("button", { name: "Repair 4 PDFs" }).click();
  await expect(page.getByText("3 PDFs are ready")).toBeVisible();
  const result = (name: string) => page.getByRole("list", { name: "New files" }).getByRole("listitem").filter({ hasText: name });
  await expect(result("healthy")).toContainText("No damage was found.");
  await expect(result("hopeless")).toContainText("No pages could be found in this file.");
  await expect(result("headless")).toContainText("3 pages could be recovered.");
  await expect(result("locked")).toContainText("No damage was found.");
});
