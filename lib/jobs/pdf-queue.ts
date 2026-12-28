import { JobError } from "@/engines/errors";
import { MUPDF_WASM_URL } from "@/engines/mupdf/load";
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
export function loadEngine(onPercent: (percent: number) => void = () => {}) {
  engine ??= compileMupdf(onPercent).catch((error: unknown) => {
    // Forget the failure, so "Try again" really tries again.
    engine = undefined;
    throw error instanceof JobError ? error : new JobError("engine-load", undefined, String(error));
  });
  return engine;
}

/** The one queue that every PDF tool shares. */
export const pdfQueue = new JobQueue({
  loadEngine,
  createWorker: () =>
    new Worker(new URL("../../workers/pdf.worker.ts", import.meta.url), { type: "module", name: "pdf" }) as JobWorker,
});
