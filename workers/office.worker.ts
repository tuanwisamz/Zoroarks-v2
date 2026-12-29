import { toJobError } from "@/engines/errors";
import { loadLibreOffice } from "@/engines/libreoffice/load";
import { loadMupdf } from "@/engines/mupdf/load";
import { openOffice } from "@/engines/office/open";
import { officeToPdf, type OfficeStage } from "@/engines/office/to-pdf";
import { JobError } from "@/engines/errors";
import type { OfficeOperation, Operations, WorkerMessage, WorkerRequest } from "@/lib/jobs/protocol";

/** Runs one Office job. The job queue then closes the worker, which frees its memory. */
const send = (message: WorkerMessage) => self.postMessage(message);
const report = (stage: OfficeStage, percent?: number) => send({ type: "progress", progress: { stage, percent } });

type OfficeRequest = Extract<WorkerRequest, { operation: OfficeOperation }>;

async function readFont(file: string): Promise<Uint8Array> {
  const response = await fetch(`/engines/libreoffice/fonts/${file}`);
  if (!response.ok) throw new JobError("engine-load", undefined, `HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

async function run(request: OfficeRequest): Promise<Operations[OfficeOperation]["result"]> {
  const { file, password } = request.input;
  // Read the file first, so a file that is gone is reported at once.
  const opened = await openOffice(new Uint8Array(await file.arrayBuffer()), request.app, password);
  if (request.operation === "inspect-office") {
    if (opened.locked) return { locked: true };
    const { ending, fonts, scripts } = opened.facts;
    return { locked: false, ending, fonts: Object.keys(fonts), scripts };
  }
  if (opened.locked) throw new JobError("wrong-password");
  if (!request.mupdf) throw new JobError("engine-load");
  const mupdf = await loadMupdf(request.mupdf);
  const lent = await Promise.all(request.fonts.map(async ({ family, name, file: font }) => ({ family, name, bytes: new Uint8Array(await font.arrayBuffer()) })));
  const { bytes, ...facts } = await officeToPdf({ libreOffice: loadLibreOffice, mupdf, readFont }, opened.bytes, opened.facts, request.choices, lent, report);
  return { file: new Blob([bytes], { type: "application/pdf" }), ...facts };
}

self.onmessage = async ({ data }: MessageEvent<OfficeRequest>) => {
  try {
    send({ type: "result", result: await run(data) });
  } catch (error) {
    const { code, item, message } = toJobError(error);
    send({ type: "problem", code, item, detail: message });
  }
};
