import { toJobError } from "@/engines/errors";
import { convertPhoto, inspectPhoto } from "@/engines/photos/convert";
import type { PhotoOperation, WorkerMessage, WorkerRequest } from "@/lib/jobs/protocol";

/** Runs one photo job. The job queue then closes the worker, which frees its memory. */
const send = (message: WorkerMessage) => self.postMessage(message);

self.onmessage = async ({ data }: MessageEvent<Extract<WorkerRequest, { operation: PhotoOperation }>>) => {
  try {
    const result =
      data.operation === "inspect-photo"
        ? { kind: await inspectPhoto(data.file) }
        : await convertPhoto(data.file, data.choices, (percent) => send({ type: "progress", progress: { stage: "writing", percent } }));
    send({ type: "result", result });
  } catch (error) {
    const { code, item, message } = toJobError(error);
    send({ type: "problem", code, item, detail: message });
  }
};
