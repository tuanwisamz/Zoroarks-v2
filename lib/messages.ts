import type { ProblemCode } from "@/engines/errors";

export interface ProblemText {
  /** What went wrong. */
  cause: string;
  /** What to do next. */
  next: string;
}

/** Problems that may go away on a second try with the same file. */
export const worthRetrying = new Set<ProblemCode>(["out-of-memory", "engine-load", "engine-failed", "incomplete-result"]);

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
    cause: "The finished file was missing pages, so it was not kept.",
    next: "Try again. If it happens again, remove one file at a time to find the cause.",
  },
  "engine-load": { cause: "The PDF tools could not start.", next: "Reload this page and try again." },
  "engine-failed": { cause: "Something went wrong while working on the files.", next: "Try again, or remove the last file you added." },
  cancelled: { cause: "You cancelled this.", next: "Start again when you are ready." },
};
