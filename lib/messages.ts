import type { ProblemCode } from "@/engines/errors";

export interface ProblemText {
  /** What went wrong. */
  cause: string;
  /** What to do next. */
  next: string;
}

/** Problems that may go away on a second try with the same file. */
export const worthRetrying = new Set<ProblemCode>(["out-of-memory", "engine-load", "engine-failed", "incomplete-result", "incomplete-photo"]);

export const problems: Record<ProblemCode, ProblemText> = {
  "not-pdf": { cause: "This is not a PDF.", next: "Remove it, or choose the PDF version of this file." },
  "empty-file": { cause: "This file is empty.", next: "Remove it, or get a new copy of the file." },
  damaged: { cause: "This PDF is damaged and cannot be read.", next: "Remove it, or get a new copy of the file." },
  "file-gone": {
    cause: "This file can no longer be read. It may have been moved, renamed or changed.",
    next: "Remove it, then add it again.",
  },
  "wrong-password": { cause: "That password does not open this file.", next: "Check the password and try again." },
  "out-of-memory": {
    cause: "The browser ran out of memory.",
    next: "Close other tabs and try again, or use fewer or smaller files.",
  },
  "incomplete-result": {
    cause: "The finished file was not complete, so it was not kept.",
    next: "Try again. If it happens again, one of the files may be damaged.",
  },
  "not-smaller": {
    cause: "This PDF is already about as small as it can get.",
    next: "Try a higher level, or keep your original file.",
  },
  "beyond-repair": {
    cause: "No pages could be found in this file.",
    next: "Look for an older copy, or ask the sender for a new one.",
  },
  "not-photo": {
    cause: "This is not a photo that Zoroarks can read.",
    next: "Remove it, or choose a JPG, PNG, HEIC or RAW file.",
  },
  "damaged-photo": { cause: "This photo is damaged and cannot be read.", next: "Remove it, or get a new copy of the photo." },
  "incomplete-photo": { cause: "The finished photo could not be opened, so it was not kept.", next: "Try again, or choose the other file type." },
  "no-heic": { cause: "HEIC photos are not supported in this copy of Zoroarks.", next: "Remove it. Other photos still work." },
  scan: {
    cause: "This PDF is a scan. It holds pictures of pages, but no real text.",
    next: "Remove it, or use the original document. This tool cannot read words in pictures.",
  },
  "no-text": { cause: "No text was found in this PDF.", next: "Remove it, or choose a PDF with text in it." },
  "no-tables": {
    cause: "No tables were found in this PDF.",
    next: "Remove it, or choose a PDF with a table. To get the text itself, use PDF to Word.",
  },
  "not-word": { cause: "This is not a Word document.", next: "Remove it, or choose a DOC or DOCX file." },
  "not-powerpoint": { cause: "This is not a PowerPoint presentation.", next: "Remove it, or choose a PPT or PPTX file." },
  "not-excel": {
    cause: "This is not an Excel workbook.",
    next: "Remove it, or choose an XLS or XLSX file. If it opens in Excel, save it there as XLSX first.",
  },
  "damaged-office": { cause: "This file is damaged and cannot be read.", next: "Remove it, or get a new copy of the file." },
  "locked-old-office": {
    cause: "This file has a password of a kind that Zoroarks cannot open.",
    next: "Open it in Microsoft Office, save it without a password, then add it again.",
  },
  "no-slides": { cause: "This presentation has no slides.", next: "Remove it, or choose another file." },
  "hidden-slides": { cause: "All slides in this presentation are hidden.", next: "Show at least one slide in PowerPoint, then add the file again." },
  "engine-load": { cause: "The tools could not start.", next: "Reload this page and try again." },
  "engine-failed": { cause: "Something went wrong while working on the files.", next: "Try again, or remove the last file you added." },
  cancelled: { cause: "You cancelled this.", next: "Start again when you are ready." },
};
