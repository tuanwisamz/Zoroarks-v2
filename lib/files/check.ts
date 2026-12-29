import { JobError } from "@/engines/errors";
import type { PdfFacts } from "@/engines/mupdf/open";
import type { PhotoKind } from "@/engines/photos/kinds";
import { jobQueue } from "@/lib/jobs/shared-queue";

/**
 * What a tool takes: sound PDFs, PDFs that may be damaged, or photos.
 * "pdf-or-scan" also says which PDFs are only pictures, and "pdf-with-text" turns those away.
 */
export type CheckKind = "pdf" | "damaged-pdf" | "pdf-or-scan" | "pdf-with-text" | "photo";

export interface FileFacts extends PdfFacts {
  /** Shown in place of the number of pages. */
  label?: string;
}

const LONGEST_ENDING = 4;

/** "JPG", "PNG" or "HEIC". A RAW photo shows its own ending, such as "CR3". */
export function photoLabel(kind: PhotoKind, name: string): string {
  if (kind !== "raw") return kind.toUpperCase();
  const ending = name.slice(name.lastIndexOf(".") + 1);
  return name.includes(".") && ending.length <= LONGEST_ENDING ? ending.toUpperCase() : "RAW";
}

/** Looks inside a file before the user can start: can it be opened, and what is it? */
export function check(kind: CheckKind, file: File, password?: string): { result: Promise<FileFacts>; cancel: () => void } {
  if (kind === "photo") {
    const { result, cancel } = jobQueue.run({ operation: "inspect-photo", file });
    return { result: result.then((photo) => ({ locked: false, pages: 0, repaired: false, label: photoLabel(photo.kind, file.name) })), cancel };
  }
  const { result, cancel } = jobQueue.run({
    operation: "inspect",
    input: { file, password },
    damagedWelcome: kind === "damaged-pdf",
    findScans: kind === "pdf-or-scan" || kind === "pdf-with-text",
  });
  if (kind === "pdf" || kind === "pdf-or-scan") return { result, cancel };
  if (kind === "pdf-with-text") {
    return {
      result: result.then((facts) => {
        if (facts.scanned === "all") throw new JobError("scan");
        return facts;
      }),
      cancel,
    };
  }
  // The Repair tool counts the pages itself, so it only says that the file is damaged.
  return { result: result.then((facts) => (facts.repaired ? { ...facts, repaired: false, label: "Damaged" } : facts)), cancel };
}
