import JSZip from "jszip";

/** Opens a Word, PowerPoint or Excel file without any of the engines that made it. */
export async function openOffice(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes);
  const read = async (name: string) => (await zip.file(name)?.async("string")) ?? "";
  return {
    read,
    /** The names of all parts that start with these letters. */
    parts: (start: string) => Object.keys(zip.files).filter((name) => name.startsWith(start)),
  };
}

/** The words of an XML part. Paragraphs become lines, and table cells are kept apart. */
export const wordsIn = (xml: string) =>
  xml
    .replace(/<wp:posOffset>.*?<\/wp:posOffset>/g, "")
    .replace(/<(w:tab|w:br)\/>/g, "\t")
    .replace(/<\/(w:p|a:p)>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/** The cells of a sheet, such as { A1: "Region", B2: 12 }. */
export async function cellsOf(bytes: Uint8Array, sheet = 1): Promise<Record<string, string | number>> {
  const book = await openOffice(bytes);
  const xml = await book.read(`xl/worksheets/sheet${sheet}.xml`);
  const cells = [...xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*>(?:<v>(.*?)<\/v>|<is><t[^>]*>(.*?)<\/t><\/is>)<\/c>/gs)];
  return Object.fromEntries(cells.map(([, place, value, words]) => [place!, words ?? Number(value)]));
}
