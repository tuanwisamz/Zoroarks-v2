import { uniqueNames } from "./names";

export interface NamedFile {
  name: string;
  file: Blob;
}

/** Hands a file to the browser's own download. */
export function downloadFile({ name, file }: NamedFile) {
  const address = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = address;
  link.download = name;
  link.click();
  // Give the browser time to start, then free the memory.
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
}

/** Packs files into one ZIP. PDFs are already compressed, so they are stored as they are. */
export async function packZip(files: NamedFile[]): Promise<Blob> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip();
  const names = uniqueNames(files.map(({ name }) => name));
  files.forEach(({ file }, index) => zip.file(names[index] ?? `file-${index}`, file));
  return zip.generateAsync({ type: "blob", compression: "STORE" });
}
