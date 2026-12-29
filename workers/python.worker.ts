import { toJobError } from "@/engines/errors";
import { convertWithPython } from "@/engines/pymupdf/convert";
import { loadPython, type PythonTask } from "@/engines/pymupdf/load";
import type { JobStage, WorkerMessage, WorkerRequest } from "@/lib/jobs/protocol";

/** Runs one job that needs Python. The job queue then closes the worker, which frees its memory. */
const send = (message: WorkerMessage) => self.postMessage(message);
const report = (stage: JobStage) => (percent: number) => send({ type: "progress", progress: { stage, percent } });

const types: Record<PythonTask, string> = {
  "to-word": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "to-powerpoint": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "to-excel": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "to-markdown": "text/markdown",
};

self.onmessage = async ({ data }: MessageEvent<Extract<WorkerRequest, { operation: PythonTask }>>) => {
  try {
    const { file, password } = data.input;
    // Read the file first, so a file that is gone is reported at once.
    const source = new Uint8Array(await file.arrayBuffer());
    const python = await loadPython(data.operation, report("loading"));
    const oneSheet = data.operation === "to-excel" && data.oneSheet;
    const { bytes, ...facts } = convertWithPython(python, data.operation, { bytes: source, password, oneSheet }, report("writing"));
    send({ type: "result", result: { file: new Blob([bytes], { type: types[data.operation] }), ...facts } as Extract<WorkerMessage, { type: "result" }>["result"] });
  } catch (error) {
    const { code, item, message } = toJobError(error);
    send({ type: "problem", code, item, detail: message });
  }
};
