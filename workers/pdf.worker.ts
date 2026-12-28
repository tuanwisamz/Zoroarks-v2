import { blobSource } from "@/engines/byte-source";
import { toJobError } from "@/engines/errors";
import { mergePdfs } from "@/engines/merge";
import { loadMupdf } from "@/engines/mupdf/load";
import { inspectPdf } from "@/engines/mupdf/open";
import { loadQpdf } from "@/engines/qpdf/load";
import type { PdfOperation, PdfOperations, WorkerMessage, WorkerRequest } from "@/lib/jobs/protocol";

/** Runs one job. The job queue then closes the worker, which frees its memory. */
const send = (message: WorkerMessage) => self.postMessage(message);

async function run(request: WorkerRequest): Promise<PdfOperations[PdfOperation]["result"]> {
  switch (request.operation) {
    case "inspect": {
      const mupdf = await loadMupdf(request.mupdf);
      return inspectPdf(mupdf, blobSource(request.input.file), request.input.password);
    }
    case "merge": {
      const mupdf = await loadMupdf(request.mupdf);
      const inputs = request.inputs.map(({ file, password }) => ({ data: file, password }));
      const { bytes, pages, bookmarksLost } = await mergePdfs(mupdf, loadQpdf, inputs, (stage, percent) =>
        send({ type: "progress", progress: { stage, percent } }),
      );
      return { file: new Blob([bytes], { type: "application/pdf" }), pages, bookmarksLost };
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
