import type { ProblemCode } from "@/engines/errors";
import type { MergeStage } from "@/engines/merge";
import type { PdfFacts } from "@/engines/mupdf/open";

export interface JobInput {
  file: Blob;
  password?: string;
}

/** What the page can ask the PDF worker to do. Each tool adds one entry. */
export interface PdfOperations {
  inspect: { request: { input: JobInput }; result: PdfFacts };
  merge: { request: { inputs: JobInput[] }; result: { file: Blob; pages: number; bookmarksLost: boolean } };
}

export type PdfOperation = keyof PdfOperations;

export type PdfJob = {
  [Name in PdfOperation]: { operation: Name } & PdfOperations[Name]["request"];
}[PdfOperation];

export type JobStage = "waiting" | "loading" | "working" | MergeStage;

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
