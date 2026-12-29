import { JobError, toJobError, type ProblemCode } from "../errors";
import type { Python, PythonTask } from "./load";

/** What the converters say about a new file. Page numbers start at 1. */
export interface PythonFacts {
  "to-word": {
    pages: number;
    /** Pages that kept their look, but whose text is in separate boxes. */
    boxes: number[];
    /** Pages whose letters could not be read, so they are pictures. */
    pictures: number[];
    /** Scans whose words came from the hidden text of a scanner program. */
    scanned: number[];
  };
  "to-powerpoint": {
    pages: number;
    /** Pages whose artwork became one picture behind the text. */
    flat: number;
    /** Pages that are only a picture, without text to edit. */
    scans: number[];
  };
  "to-excel": { pages: number; tables: number };
  "to-markdown": {
    pages: number;
    /** Pages without any text. */
    empty: number[];
    /** Scans whose words came from the hidden text of a scanner program. */
    scanned: number[];
  };
}

export interface PythonSource {
  bytes: Uint8Array;
  password?: string;
  /** For Excel: all tables below each other, instead of a sheet for each. */
  oneSheet?: boolean;
}

const endings: Record<PythonTask, string> = { "to-word": "docx", "to-powerpoint": "pptx", "to-excel": "xlsx", "to-markdown": "md" };

/** Turns a PDF into another kind of file. The converters open their own result before they say it is fine. */
export function convertWithPython<Task extends PythonTask>(
  python: Python,
  task: Task,
  { bytes, password, oneSheet = false }: PythonSource,
  onPercent: (percent: number) => void = () => {},
): { bytes: Uint8Array<ArrayBuffer> } & PythonFacts[Task] {
  if (bytes.byteLength === 0) throw new JobError("empty-file");
  const source = "/source.pdf";
  const target = `/result.${endings[task]}`;
  try {
    python.FS.writeFile(source, bytes, { canOwn: true });
    const { convert } = python.pyimport("main");
    const answer = convert?.(task, source, target, password ?? "", oneSheet, (percent: number) => onPercent(Math.round(percent)));
    const found = JSON.parse(String(answer)) as { problem: ProblemCode } | PythonFacts[Task];
    if ("problem" in found) throw new JobError(found.problem);
    // Both files are in memory. With large photos, the result does not fit next to the original.
    python.FS.unlink(source);
    return { bytes: python.FS.readFile(target), ...found };
  } catch (error) {
    throw toJobError(error);
  }
}
