import type { ProblemCode } from "@/engines/errors";
import type { MergeStage } from "@/engines/merge";
import type { PageEdit } from "@/engines/mupdf/edit-pages";
import type { PdfFacts } from "@/engines/mupdf/open";

export interface JobInput {
  file: Blob;
  password?: string;
}

export interface NewPdf {
  file: Blob;
  pages: number;
}

/** What the page can ask the PDF worker to do. */
export interface PdfOperations {
  inspect: { request: { input: JobInput }; result: PdfFacts };
  merge: { request: { inputs: JobInput[] }; result: NewPdf & { bookmarksLost: boolean } };
  /** Makes one new PDF from each group of page positions. Used by remove, extract, reorder and split. */
  pick: { request: { input: JobInput; groups: number[][] }; result: { files: NewPdf[] } };
  /** Turns, crops or numbers pages. */
  edit: { request: { input: JobInput; edit: PageEdit }; result: NewPdf };
  zip: { request: { files: { name: string; file: Blob }[] }; result: { file: Blob } };
}

export type PdfOperation = keyof PdfOperations;

export type PdfJob = {
  [Name in PdfOperation]: { operation: Name } & PdfOperations[Name]["request"];
}[PdfOperation];

export type JobStage = "waiting" | "loading" | "working" | "writing" | "packing" | MergeStage;

export interface JobProgress {
  stage: JobStage;
  percent: number;
}

/** Sent to a worker once, when its job starts. */
export type WorkerRequest = PdfJob & { mupdf: WebAssembly.Module };

export type WorkerMessage =
  | { type: "progress"; progress: JobProgress }
  | { type: "result"; result: PdfOperations[PdfOperation]["result"] }
  | { type: "problem"; code: ProblemCode; item?: number; detail: string };
