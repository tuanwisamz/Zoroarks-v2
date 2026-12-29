import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";
import { readJpeg } from "@/engines/photos/jpeg";
import { readPng } from "@/engines/photos/png";
import { displayP3 } from "@/engines/photos/profiles";
import { mupdf } from "../support/engines";
import { CAMERA, DATE, GREEN, RED, testDng, testExif, testHeic, testJpg, testPng } from "../support/make-photo";
import { addFiles, downloadBytes, openPage, pdfFile, photoFile, rows, watchComplaints } from "./helpers";

const open = (page: Page) => openPage(page, "/tools/image-converter");
const text = (bytes: Uint8Array | undefined) => Buffer.from(bytes ?? []).toString("latin1");
const WHITE = [255, 255, 255];

/** The size of a finished photo, and its color at a place given as parts of its width and height. */
function look(bytes: Uint8Array) {
  const picture = new mupdf.Image(bytes).toPixmap();
  const [width, height, step] = [picture.getWidth(), picture.getHeight(), picture.getNumberOfComponents()];
  const dots = picture.getPixels();
  return { width, height, at: (x: number, y: number) => [...dots.slice((Math.floor(y * height) * width + Math.floor(x * width)) * step).slice(0, 3)] };
}

function expectColor(actual: number[], wanted: readonly number[], tolerance = 6) {
  const off = Math.max(...wanted.map((value, index) => Math.abs(value - actual[index]!)));
  expect(off, `${actual.join()} instead of ${wanted.join()}`).toBeLessThanOrEqual(tolerance);
}

async function convert(page: Page, file: ReturnType<typeof photoFile>, { png = false, remove = false } = {}) {
  await addFiles(page, [file]);
  if (png) await page.getByRole("radio", { name: "PNG" }).check();
  if (remove) await page.getByLabel("Remove hidden photo data").check();
  await page.getByRole("button", { name: "Convert photo" }).click();
  await expect(page.getByText("Your photo is ready")).toBeVisible();
  return downloadBytes(page);
}

test("turns a HEIC into an upright JPG with its colors, date and place", async ({ page }) => {
  const complaints = watchComplaints(page);
  await open(page);
  const { name, bytes } = await convert(page, photoFile("IMG_1.HEIC", testHeic()));
  await expect(page.getByText("64 × 96 pixels")).toBeVisible();
  expect(name).toBe("IMG_1.jpg");
  const { width, height, at } = look(bytes);
  expect([width, height]).toEqual([64, 96]);
  expectColor(at(0.5, 0.2), RED);
  expectColor(at(0.5, 0.8), GREEN);
  const { exif, profile } = readJpeg(bytes);
  expect(text(exif)).toContain(DATE);
  expect(profile).toEqual(displayP3());
  expect(complaints).toEqual([]);
});

test("removes hidden data when asked, but keeps the colors right", async ({ page }) => {
  await open(page);
  const { bytes } = await convert(page, photoFile("IMG_1.HEIC", testHeic()), { remove: true });
  const hidden = readJpeg(bytes);
  expect(hidden.exif).toBeUndefined();
  expect(hidden.profile).toBeDefined();
  expect(text(bytes)).not.toMatch(/Zoroarks|2026/);
});

test("develops a RAW photo without a camera picture, and turns it upright", async ({ page }) => {
  await open(page);
  await addFiles(page, [photoFile("shot.dng", testDng(6))]);
  await expect(rows(page).first()).toContainText("DNG");
  await page.getByRole("radio", { name: "PNG" }).check();
  await page.getByRole("button", { name: "Convert photo" }).click();
  const { name, bytes } = await downloadBytes(page);
  expect(name).toBe("shot.png");
  const { width, height, at } = look(bytes);
  expect([width, height]).toEqual([96, 128]);
  const [top, bottom] = [at(0.5, 0.2), at(0.5, 0.8)];
  expect(top[0]).toBeGreaterThan(top[1]! + 60);
  expect(bottom[1]).toBeGreaterThan(bottom[0]! + 60);
  const { exif } = await readPng(bytes);
  expect(text(exif)).toContain(CAMERA);
  expect(text(exif)).toContain(DATE);
});

test("does not save a JPG a second time, unless it has to be turned", async ({ page }) => {
  await open(page);
  const upright = testJpg({ exif: testExif() });
  const same = await convert(page, photoFile("a.jpg", upright));
  expect(same.name).toBe("a-converted.jpg");
  expect(same.bytes).toEqual(upright);

  await page.getByRole("button", { name: "Start again" }).click();
  const { bytes } = await convert(page, photoFile("b.jpg", testJpg({ exif: testExif(6) })));
  const { width, height, at } = look(bytes);
  expect([width, height]).toEqual([64, 96]);
  expectColor(at(0.5, 0.2), RED);
  expectColor(at(0.5, 0.8), GREEN);
});

test("see-through parts become white in a JPG and stay see-through in a PNG", async ({ page }) => {
  await open(page);
  const original = testPng({ seeThrough: true });
  const { bytes } = await convert(page, photoFile("logo.png", original));
  expectColor(look(bytes).at(0.2, 0.5), RED);
  expectColor(look(bytes).at(0.8, 0.5), WHITE);
  await page.getByRole("button", { name: "Start again" }).click();
  expect((await convert(page, photoFile("logo.png", original), { png: true })).bytes).toEqual(original);
});

test("a broken photo does not stop the others, and all come in one ZIP", async ({ page }) => {
  await open(page);
  await addFiles(page, [
    photoFile("a.heic", testHeic()),
    photoFile("cut.jpg", testJpg().slice(0, 100)),
    photoFile("cut.heic", testHeic().slice(0, 500)),
    photoFile("notes.jpg", new TextEncoder().encode("Only text")),
    pdfFile("empty.png", new Uint8Array()),
    photoFile("a.png", testPng()),
  ]);
  await expect(rows(page).filter({ hasText: "notes.jpg" })).toContainText("This is not a photo that Zoroarks can read.");
  await expect(rows(page).filter({ hasText: "empty.png" })).toContainText("This file is empty.");
  await page.getByRole("button", { name: "Convert 4 photos" }).click();
  await expect(page.getByText("2 photos are ready")).toBeVisible();
  await expect(page.getByText("This photo is damaged and cannot be read.")).toHaveCount(2);
  const { name, bytes } = await downloadBytes(page, "Download all as ZIP");
  expect(name).toBe("photos.zip");
  expect(Object.keys((await JSZip.loadAsync(bytes)).files).toSorted()).toEqual(["a (1).jpg", "a.jpg"]);
});

test("says so when the end of a photo is missing", async ({ page }) => {
  await open(page);
  const whole = testPng({ width: 1200, height: 900, noise: true });
  await addFiles(page, [photoFile("half.png", whole.slice(0, whole.length / 2))]);
  await page.getByRole("button", { name: "Convert photo" }).click();
  // Browsers differ: some show the half that arrived, others refuse it.
  await expect(page.getByText(/The end of this photo is missing|This photo is damaged/).first()).toBeVisible();
});

test("other photos still work when the HEIC engine is missing", async ({ page }) => {
  await page.context().route("**/engines/libheif/**", (route) => route.fulfill({ status: 404, body: "" }));
  await open(page);
  await addFiles(page, [photoFile("a.heic", testHeic()), photoFile("b.png", testPng()), photoFile("c.dng", testDng())]);
  await expect(rows(page).first()).toContainText("HEIC photos are not supported in this copy of Zoroarks.");
  await expect(page.getByText("1 file will be left out.")).toBeVisible();
  await page.getByRole("button", { name: "Convert 2 photos" }).click();
  await expect(page.getByText("2 photos are ready")).toBeVisible();
});

test("loads no PDF engine, and nothing from other addresses", async ({ page, baseURL }) => {
  const requests: string[] = [];
  page.context().on("request", (request) => requests.push(request.url()));
  await open(page);
  await addFiles(page, [photoFile("a.heic", testHeic()), photoFile("b.dng", testDng()), photoFile("c.png", testPng())]);
  await page.getByRole("button", { name: "Convert 3 photos" }).click();
  await expect(page.getByText("3 photos are ready")).toBeVisible();
  await downloadBytes(page, "Download all as ZIP");
  // Edge loads its own download list from edge: addresses, which are part of the browser.
  expect(requests.filter((address) => address.startsWith("http") && !address.startsWith(baseURL!))).toEqual([]);
  expect(requests.filter((address) => address.includes("mupdf"))).toEqual([]);
});

test("cancel keeps the photos that are finished", async ({ page }) => {
  await open(page);
  const large = photoFile("large.png", testPng({ width: 7000, height: 5000 }));
  await addFiles(page, [photoFile("small.png", testPng()), large, large, large]);
  await page.getByRole("button", { name: "Convert 4 photos" }).click();
  await expect(page.getByRole("list", { name: "Progress" }).getByRole("listitem").first()).toContainText("Finished");
  // The first half second is ignored, so that a double-click cannot cancel.
  await page.waitForTimeout(550);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText(/photos? (is|are) ready/)).toBeVisible();
  await expect(page.getByText("You cancelled this.").first()).toBeVisible();
  await expect.poll(() => page.workers().length).toBe(0);
});
