import type { ProblemCode } from "@/engines/errors";
import type { MergeStage } from "@/engines/merge";
import type { CompressLevel } from "@/engines/mupdf/shrink-pictures";
import type { PageEdit } from "@/engines/mupdf/edit-pages";
import type { PdfFacts } from "@/engines/mupdf/open";
import type { Script } from "@/engines/office/fonts-used";
import type { OfficeApp, OfficeEnding } from "@/engines/office/open";
import type { OfficeChoices, OfficeResult } from "@/engines/office/to-pdf";
import type { NewPhoto, PhotoChoices } from "@/engines/photos/convert";
import type { PhotoKind } from "@/engines/photos/kinds";
import type { PythonFacts, PythonSource } from "@/engines/pymupdf/convert";
import type { PythonTask } from "@/engines/pymupdf/load";

export interface JobInput {
  file: Blob;
  password?: string;
}

export interface NewPdf {
  file: Blob;
  pages: number;
}

/** What the page knows about an Office file before the work starts. */
export type OfficeInspection = { locked: true } | { locked: false; ending: OfficeEnding; fonts: string[]; scripts: Script[] };

/** One font file from the user's computer. */
export interface SharedFont {
  family: string;
  name: string;
  file: Blob;
}

type NewFrom<Task extends PythonTask> = { file: Blob } & PythonFacts[Task];

/** What the page can ask a worker to do. */
export interface Operations {
  /**
   * With "damagedWelcome", a file that cannot be read is no problem, because it is about to be repaired.
   * With "findScans", it also looks for pages that are only pictures.
   */
  inspect: { request: { input: JobInput; damagedWelcome?: boolean; findScans?: boolean }; result: PdfFacts };
  merge: { request: { inputs: JobInput[] }; result: NewPdf & { bookmarksLost: boolean } };
  /** Makes one new PDF from each group of page positions. Used by remove, extract, reorder and split. */
  pick: { request: { input: JobInput; groups: number[][] }; result: { files: NewPdf[] } };
  /** Turns, crops or numbers pages. */
  edit: { request: { input: JobInput; edit: PageEdit }; result: NewPdf };
  compress: { request: { input: JobInput; level: CompressLevel }; result: NewPdf };
  repair: { request: { input: JobInput }; result: NewPdf & { damaged: boolean; emptyPages: number } };
  "to-word": { request: { input: JobInput }; result: NewFrom<"to-word"> };
  "to-powerpoint": { request: { input: JobInput }; result: NewFrom<"to-powerpoint"> };
  "to-excel": { request: { input: JobInput } & Pick<PythonSource, "oneSheet">; result: NewFrom<"to-excel"> };
  "to-markdown": { request: { input: JobInput }; result: NewFrom<"to-markdown"> };
  "inspect-photo": { request: { file: Blob }; result: { kind: PhotoKind } };
  photo: { request: { file: Blob; choices: PhotoChoices }; result: NewPhoto };
  "inspect-office": { request: { input: JobInput; app: OfficeApp }; result: OfficeInspection };
  "office-to-pdf": {
    request: { input: JobInput; app: OfficeApp; choices: OfficeChoices; fonts: SharedFont[] };
    result: { file: Blob } & Omit<OfficeResult, "bytes">;
  };
  zip: { request: { files: { name: string; file: Blob }[] }; result: { file: Blob } };
}

export type Operation = keyof Operations;

export type Job = {
  [Name in Operation]: { operation: Name } & Operations[Name]["request"];
}[Operation];

/** Done by workers/office.worker.ts. */
export type OfficeOperation = "inspect-office" | "office-to-pdf";

/** Done by workers/photo.worker.ts. Python jobs are done by workers/python.worker.ts, and all others by workers/pdf.worker.ts. */
export type PhotoOperation = "inspect-photo" | "photo";

export type JobStage = "waiting" | "loading" | "working" | "writing" | "packing" | MergeStage;

export interface JobProgress {
  stage: JobStage;
  /** Left out when the engine cannot say how far it is. */
  percent?: number;
}

/** Sent to a worker once, when its job starts. Jobs without PDFs get no PDF engine. */
export type WorkerRequest = Job & { mupdf?: WebAssembly.Module };

export type WorkerMessage =
  | { type: "progress"; progress: JobProgress }
  | { type: "result"; result: Operations[Operation]["result"] }
  | { type: "problem"; code: ProblemCode; item?: number; detail: string };
