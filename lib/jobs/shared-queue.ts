import { JobError } from "@/engines/errors";
import { MUPDF_WASM_URL } from "@/engines/mupdf/load";
import type { Operation } from "./protocol";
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

/** These jobs do not touch a PDF, so they do not wait for the PDF engine. */
const withoutMupdf = new Set<Operation>(["inspect-photo", "photo", "zip"]);
const isPhotoJob = (operation: Operation) => operation === "photo" || operation === "inspect-photo";

/** The one queue that every tool shares, so only one heavy job runs at a time. */
export const jobQueue = new JobQueue({
  loadEngine: async (operation, onPercent) => (withoutMupdf.has(operation) ? undefined : loadMupdfOnce(onPercent)),
  // The bundler finds the workers by these exact lines, so the address cannot be a variable.
  createWorker: (operation) =>
    (isPhotoJob(operation)
      ? new Worker(new URL("../../workers/photo.worker.ts", import.meta.url), { type: "module", name: "photo" })
      : new Worker(new URL("../../workers/pdf.worker.ts", import.meta.url), { type: "module", name: "pdf" })) as JobWorker,
});
