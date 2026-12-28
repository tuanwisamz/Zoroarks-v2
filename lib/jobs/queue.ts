import { JobError, toJobError } from "@/engines/errors";
import type { JobProgress, PdfJob, PdfOperation, PdfOperations, WorkerMessage, WorkerRequest } from "./protocol";

/** The parts of a Web Worker the queue uses, so tests can stand in for it. */
export interface JobWorker {
  postMessage(request: WorkerRequest): void;
  terminate(): void;
  onmessage: ((event: { data: WorkerMessage }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
}

export interface QueueSetup {
  createWorker: () => JobWorker;
  /** Downloads and compiles the engine once. Later calls return at once. */
  loadEngine: (onPercent: (percent: number) => void) => Promise<WebAssembly.Module>;
}

export interface JobHandle<Name extends PdfOperation> {
  result: Promise<PdfOperations[Name]["result"]>;
  cancel: () => void;
}

interface QueuedJob {
  start: () => Promise<void>;
}

/** Runs one heavy job at a time. Every job gets a new worker, closed as soon as the job ends. */
export class JobQueue {
  private waiting: QueuedJob[] = [];
  private busy = false;

  constructor(private readonly setup: QueueSetup) {}

  run<Name extends PdfOperation>(
    job: Extract<PdfJob, { operation: Name }>,
    onProgress: (progress: JobProgress) => void = () => {},
  ): JobHandle<Name> {
    const { promise, resolve, reject } = Promise.withResolvers<PdfOperations[Name]["result"]>();
    let worker: JobWorker | undefined;
    let ended = false;
    let release = () => {};

    const end = (finish: () => void) => {
      if (ended) return;
      ended = true;
      worker?.terminate();
      finish();
      release();
    };
    const fail = (error: unknown) => end(() => reject(toJobError(error)));

    const queued: QueuedJob = {
      start: () =>
        new Promise<void>((done) => {
          release = done;
          onProgress({ stage: "loading", percent: 0 });
          this.setup
            .loadEngine((percent) => !ended && onProgress({ stage: "loading", percent }))
            .then((mupdf) => {
              if (ended) return;
              worker = this.setup.createWorker();
              worker.onmessage = ({ data }) => {
                if (ended) return;
                if (data.type === "progress") onProgress(data.progress);
                else if (data.type === "problem") fail(new JobError(data.code, data.item, data.detail));
                else end(() => resolve(data.result as PdfOperations[Name]["result"]));
              };
              worker.onerror = (event) => fail(new JobError("engine-failed", undefined, event.message));
              onProgress({ stage: "working", percent: 0 });
              worker.postMessage({ ...job, mupdf });
            })
            .catch(fail);
        }),
    };

    onProgress({ stage: "waiting", percent: 0 });
    this.waiting.push(queued);
    void this.next();

    return {
      result: promise,
      cancel: () => {
        this.waiting = this.waiting.filter((other) => other !== queued);
        fail(new JobError("cancelled"));
      },
    };
  }

  private async next() {
    if (this.busy) return;
    const job = this.waiting.shift();
    if (!job) return;
    this.busy = true;
    await job.start();
    this.busy = false;
    void this.next();
  }
}
