import { blobSource } from "@/engines/byte-source";
import { compressPdf } from "@/engines/compress";
import { editPdf } from "@/engines/edit-pdf";
import { JobError, toJobError } from "@/engines/errors";
import { mergePdfs } from "@/engines/merge";
import { loadMupdf } from "@/engines/mupdf/load";
import { inspectPdf } from "@/engines/mupdf/open";
import { pickPages } from "@/engines/pick-pages";
import type { PythonTask } from "@/engines/pymupdf/load";
import { loadQpdf } from "@/engines/qpdf/load";
import { inspectForRepair, repairPdf } from "@/engines/repair";
import type { PdfBytes } from "@/engines/source";
import { packZip } from "@/lib/download/save";
import type { JobInput, JobStage, NewPdf, OfficeOperation, Operation, Operations, PhotoOperation, WorkerMessage, WorkerRequest } from "@/lib/jobs/protocol";

/** Runs one job. The job queue then closes the worker, which frees its memory. */
const send = (message: WorkerMessage) => self.postMessage(message);
const report = (stage: JobStage) => (percent: number) => send({ type: "progress", progress: { stage, percent } });

const sourceOf = ({ file, password }: JobInput) => ({ data: file, password });
const newPdf = (bytes: PdfBytes, pages: number): NewPdf => ({ file: new Blob([bytes], { type: "application/pdf" }), pages });

type PdfRequest = Exclude<WorkerRequest, { operation: OfficeOperation | PhotoOperation | PythonTask }>;

async function run(request: PdfRequest): Promise<Operations[Operation]["result"]> {
  if (request.operation === "zip") return { file: await packZip(request.files, report("packing")) };
  if (!request.mupdf) throw new JobError("engine-load");
  const mupdf = await loadMupdf(request.mupdf);
  switch (request.operation) {
    case "inspect":
      return request.damagedWelcome
        ? inspectForRepair(mupdf, blobSource(request.input.file), request.input.password)
        : inspectPdf(mupdf, blobSource(request.input.file), request.input.password, request.findScans);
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
    case "compress": {
      const { bytes, pages } = compressPdf(mupdf, sourceOf(request.input), request.level, report("writing"));
      return newPdf(bytes, pages);
    }
    case "repair": {
      const { bytes, pages, damaged, emptyPages } = repairPdf(mupdf, sourceOf(request.input), report("writing"));
      return { ...newPdf(bytes, pages), damaged, emptyPages };
    }
  }
}

self.onmessage = async ({ data }: MessageEvent<PdfRequest>) => {
  try {
    send({ type: "result", result: await run(data) });
  } catch (error) {
    const { code, item, message } = toJobError(error);
    send({ type: "problem", code, item, detail: message });
  }
};
