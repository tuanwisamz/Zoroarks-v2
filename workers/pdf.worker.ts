import { blobSource } from "@/engines/byte-source";
import { editPdf } from "@/engines/edit-pdf";
import { toJobError } from "@/engines/errors";
import { mergePdfs } from "@/engines/merge";
import { loadMupdf } from "@/engines/mupdf/load";
import { inspectPdf } from "@/engines/mupdf/open";
import { pickPages } from "@/engines/pick-pages";
import { loadQpdf } from "@/engines/qpdf/load";
import type { PdfBytes } from "@/engines/source";
import { packZip } from "@/lib/download/save";
import type { JobInput, JobStage, NewPdf, PdfOperation, PdfOperations, WorkerMessage, WorkerRequest } from "@/lib/jobs/protocol";

/** Runs one job. The job queue then closes the worker, which frees its memory. */
const send = (message: WorkerMessage) => self.postMessage(message);
const report = (stage: JobStage) => (percent: number) => send({ type: "progress", progress: { stage, percent } });

const sourceOf = ({ file, password }: JobInput) => ({ data: file, password });
const newPdf = (bytes: PdfBytes, pages: number): NewPdf => ({ file: new Blob([bytes], { type: "application/pdf" }), pages });

async function run(request: WorkerRequest): Promise<PdfOperations[PdfOperation]["result"]> {
  if (request.operation === "zip") return { file: await packZip(request.files, report("packing")) };
  const mupdf = await loadMupdf(request.mupdf);
  switch (request.operation) {
    case "inspect":
      return inspectPdf(mupdf, blobSource(request.input.file), request.input.password);
    case "merge": {
      const { bytes, pages, bookmarksLost } = await mergePdfs(mupdf, loadQpdf, request.inputs.map(sourceOf), (stage, percent) =>
        report(stage)(percent),
      );
      return { ...newPdf(bytes, pages), bookmarksLost };
    }
    case "pick": {
      const files: NewPdf[] = [];
      const keep = (bytes: PdfBytes, pages: number) => void files.push(newPdf(bytes, pages));
      await pickPages(mupdf, loadQpdf, sourceOf(request.input), request.groups, keep, report("writing"));
      return { files };
    }
    case "edit": {
      const { bytes, pages } = editPdf(mupdf, sourceOf(request.input), request.edit, report("writing"));
      return newPdf(bytes, pages);
    }
  }
}

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    send({ type: "result", result: await run(data) });
  } catch (error) {
    const { code, item, message } = toJobError(error);
    send({ type: "problem", code, item, detail: message });
  }
};
