import { JobError } from "@/engines/errors";
import { MUPDF_WASM_URL } from "@/engines/mupdf/load";
import type { PythonTask } from "@/engines/pymupdf/load";
import type { OfficeOperation, Operation, PhotoOperation } from "./protocol";
import { JobQueue, type JobWorker } from "./queue";

let engine: Promise<WebAssembly.Module> | undefined;

async function compileMupdf(onPercent: (percent: number) => void): Promise<WebAssembly.Module> {
  const response = await fetch(MUPDF_WASM_URL);
  if (!response.ok || !response.body) throw new JobError("engine-load", undefined, `HTTP ${response.status}`);
  const total = Number(response.headers.get("Content-Length"));
  let loaded = 0;
  const counted = response.body.pipeThrough(
    new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform(chunk, controller) {
        loaded += chunk.byteLength;
        if (total > 0) onPercent(Math.min(100, Math.round((100 * loaded) / total)));
        controller.enqueue(chunk);
      },
    }),
  );
  return WebAssembly.compileStreaming(new Response(counted, { headers: { "Content-Type": "application/wasm" } }));
}

/** Downloads and compiles MuPDF once. Every worker then gets the same compiled copy. */
export function loadMupdfOnce(onPercent: (percent: number) => void = () => {}) {
  engine ??= compileMupdf(onPercent).catch((error: unknown) => {
    // Forget the failure, so "Try again" really tries again.
    engine = undefined;
    throw error instanceof JobError ? error : new JobError("engine-load", undefined, String(error));
  });
  return engine;
}

const photoJobs = new Set<Operation>(["inspect-photo", "photo"] satisfies PhotoOperation[]);
const pythonJobs = new Set<Operation>(["to-word", "to-powerpoint", "to-excel", "to-markdown"] satisfies PythonTask[]);
const officeJobs = new Set<Operation>(["inspect-office", "office-to-pdf"] satisfies OfficeOperation[]);
/** These jobs do not wait for MuPDF. They hold no PDF, and Python brings its own copy. */
const needsMupdf = (operation: Operation) => !photoJobs.has(operation) && !pythonJobs.has(operation) && operation !== "zip" && operation !== "inspect-office";

/** The one queue that every tool shares, so only one heavy job runs at a time. */
export const jobQueue = new JobQueue({
  loadEngine: async (operation, onPercent) => (needsMupdf(operation) ? loadMupdfOnce(onPercent) : undefined),
  // The bundler finds the workers by these exact lines, so the address cannot be a variable.
  createWorker: (operation) =>
    (photoJobs.has(operation)
      ? new Worker(new URL("../../workers/photo.worker.ts", import.meta.url), { type: "module", name: "photo" })
      : pythonJobs.has(operation)
        ? new Worker(new URL("../../workers/python.worker.ts", import.meta.url), { type: "module", name: "python" })
        : officeJobs.has(operation)
          ? new Worker(new URL("../../workers/office.worker.ts", import.meta.url), { type: "module", name: "office" })
          : new Worker(new URL("../../workers/pdf.worker.ts", import.meta.url), { type: "module", name: "pdf" })) as JobWorker,
});
