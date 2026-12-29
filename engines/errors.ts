/** Everything that can go wrong with a job. lib/messages.ts turns these into words. */
export type ProblemCode =
  | "not-pdf"
  | "empty-file"
  | "damaged"
  | "file-gone"
  | "wrong-password"
  | "out-of-memory"
  | "incomplete-result"
  | "not-smaller"
  | "beyond-repair"
  | "not-photo"
  | "damaged-photo"
  | "incomplete-photo"
  | "no-heic"
  | "scan"
  | "no-text"
  | "no-tables"
  | "not-word"
  | "not-powerpoint"
  | "not-excel"
  | "damaged-office"
  | "locked-old-office"
  | "no-slides"
  | "hidden-slides"
  | "engine-load"
  | "engine-failed"
  | "cancelled";

export class JobError extends Error {
  constructor(
    readonly code: ProblemCode,
    /** Position of the file that caused it, when known. */
    readonly item?: number,
    detail?: string,
  ) {
    super(detail ?? code);
    this.name = "JobError";
  }
}

const memoryWords = /out of memory|malloc|calloc|realloc|bad_alloc|allocation|memory access|enlarge memory/i;
/** What browsers report when a chosen file was moved or changed on disk. */
const goneNames = new Set(["NotReadableError", "NotFoundError"]);

/** Turns any engine failure into a JobError, keeping a JobError as it is. */
export function toJobError(error: unknown, fallback: ProblemCode = "engine-failed", item?: number): JobError {
  if (error instanceof JobError) return error;
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  let code = fallback;
  if (error instanceof Error && goneNames.has(error.name)) code = "file-gone";
  else if (error instanceof RangeError || memoryWords.test(text)) code = "out-of-memory";
  return new JobError(code, item, text);
}
