import type { ProblemCode } from "@/engines/errors";
import type { MergeStage } from "@/engines/merge";
import type { CompressLevel } from "@/engines/mupdf/shrink-pictures";
import type { PageEdit } from "@/engines/mupdf/edit-pages";
import type { PdfFacts } from "@/engines/mupdf/open";
import type { NewPhoto, PhotoChoices } from "@/engines/photos/convert";
import type { PhotoKind } from "@/engines/photos/kinds";

export interface JobInput {
  file: Blob;
  password?: string;
}

export interface NewPdf {
  file: Blob;
  pages: number;
}

/** What the page can ask a worker to do. */
export interface Operations {
  /** With "damagedWelcome", a file that cannot be read is no problem, because it is about to be repaired. */
  inspect: { request: { input: JobInput; damagedWelcome?: boolean }; result: PdfFacts };
  merge: { request: { inputs: JobInput[] }; result: NewPdf & { bookmarksLost: boolean } };
  /** Makes one new PDF from each group of page positions. Used by remove, extract, reorder and split. */
  pick: { request: { input: JobInput; groups: number[][] }; result: { files: NewPdf[] } };
  /** Turns, crops or numbers pages. */
  edit: { request: { input: JobInput; edit: PageEdit }; result: NewPdf };
  compress: { request: { input: JobInput; level: CompressLevel }; result: NewPdf };
  repair: { request: { input: JobInput }; result: NewPdf & { damaged: boolean; emptyPages: number } };
  "inspect-photo": { request: { file: Blob }; result: { kind: PhotoKind } };
  photo: { request: { file: Blob; choices: PhotoChoices }; result: NewPhoto };
  zip: { request: { files: { name: string; file: Blob }[] }; result: { file: Blob } };
}

export type Operation = keyof Operations;

export type Job = {
  [Name in Operation]: { operation: Name } & Operations[Name]["request"];
}[Operation];

/** Done by workers/photo.worker.ts. Every other job is done by workers/pdf.worker.ts. */
export type PhotoOperation = "inspect-photo" | "photo";

export type JobStage = "waiting" | "loading" | "working" | "writing" | "packing" | MergeStage;

export interface JobProgress {
  stage: JobStage;
  percent: number;
}

/** Sent to a worker once, when its job starts. Jobs without PDFs get no PDF engine. */
export type WorkerRequest = Job & { mupdf?: WebAssembly.Module };

export type WorkerMessage =
  | { type: "progress"; progress: JobProgress }
  | { type: "result"; result: Operations[Operation]["result"] }
  | { type: "problem"; code: ProblemCode; item?: number; detail: string };
