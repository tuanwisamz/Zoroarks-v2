import { readFile } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";

export const pdfFile = (name: string, bytes: Uint8Array) => ({ name, mimeType: "application/pdf", buffer: Buffer.from(bytes) });

export async function addFiles(page: Page, files: ReturnType<typeof pdfFile>[] | string[]) {
  await page.getByTestId("file-picker").setInputFiles(files as string[]);
}

/** Opens a page and waits until React runs it. Before that, buttons show but do nothing. */
export async function openPage(page: Page, address: string) {
  await page.goto(address);
  await expect(page.getByRole("button", { name: "Choose PDF files" })).toBeVisible();
  await page.waitForFunction(() => Object.keys(document.querySelector("[data-add-files]") ?? {}).some((key) => key.startsWith("__react")));
}

export const openMerge = (page: Page) => openPage(page, "/tools/merge");

/** Drops files the way a person does, instead of using the file picker. */
export async function dropFiles(page: Page, files: ReturnType<typeof pdfFile>[]) {
  const target = page.locator("[data-over]");
  const dataTransfer = await page.evaluateHandle(
    (items) => {
      const transfer = new DataTransfer();
      for (const { name, bytes } of items) transfer.items.add(new File([new Uint8Array(bytes)], name, { type: "application/pdf" }));
      return transfer;
    },
    files.map(({ name, buffer }) => ({ name, bytes: [...buffer] })),
  );
  await target.dispatchEvent("dragenter", { dataTransfer });
  await expect(target).toHaveAttribute("data-over", "true");
  await target.dispatchEvent("drop", { dataTransfer });
  await expect(target).toHaveAttribute("data-over", "false");
}

export const rows = (page: Page) => page.getByRole("list", { name: /^Files/ }).getByRole("listitem");

export const rowNames = (page: Page) =>
  rows(page).evaluateAll((items) => items.map((item) => item.querySelector("span[title]")?.getAttribute("title")));

export async function downloadBytes(page: Page) {
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download" }).click()]);
  return { name: download.suggestedFilename(), bytes: new Uint8Array(await readFile(await download.path())) };
}
