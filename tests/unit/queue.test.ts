import { describe, expect, it, vi } from "vitest";
import type { JobProgress, WorkerMessage, WorkerRequest } from "@/lib/jobs/protocol";
import { JobQueue, type JobWorker } from "@/lib/jobs/queue";

class FakeWorker implements JobWorker {
  request?: WorkerRequest;
  closed = false;
  onmessage: JobWorker["onmessage"] = null;
  onerror: JobWorker["onerror"] = null;
  postMessage(request: WorkerRequest) {
    this.request = request;
  }
  terminate() {
    this.closed = true;
  }
  say(message: WorkerMessage) {
    this.onmessage?.({ data: message });
  }
  finish(pages: number) {
    this.say({ type: "result", result: { locked: false, pages, repaired: false } });
  }
}

function setup(loadEngine: () => Promise<WebAssembly.Module> = async () => ({}) as WebAssembly.Module) {
  const workers: FakeWorker[] = [];
  const queue = new JobQueue({
    loadEngine,
    createWorker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
  });
  const inspect = (onProgress?: (progress: JobProgress) => void) =>
    queue.run({ operation: "inspect", input: { file: new Blob() } }, onProgress);
  const started = (count: number) => vi.waitFor(() => expect(workers.filter((worker) => worker.request)).toHaveLength(count));
  return { workers, inspect, started };
}

describe("job queue", () => {
  it("runs one job at a time and closes each worker", async () => {
    const { workers, inspect, started } = setup();
    const first = inspect();
    const second = inspect();
    await started(1);
    expect(workers).toHaveLength(1);
    workers[0]?.finish(4);
    await expect(first.result).resolves.toMatchObject({ pages: 4 });
    expect(workers[0]?.closed).toBe(true);
    await started(2);
    workers[1]?.finish(7);
    await expect(second.result).resolves.toMatchObject({ pages: 7 });
    expect(workers[1]?.closed).toBe(true);
  });

  it("goes on with the next job after a failure or a crash", async () => {
    const { workers, inspect, started } = setup();
    const jobs = [inspect(), inspect(), inspect()];
    await started(1);
    workers[0]?.say({ type: "problem", code: "damaged", detail: "broken" });
    await expect(jobs[0]?.result).rejects.toMatchObject({ code: "damaged" });
    await started(2);
    workers[1]?.onerror?.({ message: "crash" });
    await expect(jobs[1]?.result).rejects.toMatchObject({ code: "engine-failed" });
    await started(3);
    workers[2]?.finish(1);
    await expect(jobs[2]?.result).resolves.toMatchObject({ pages: 1 });
    expect(workers.every((worker) => worker.closed)).toBe(true);
  });

  it("cancels a running job at once and ignores what it says later", async () => {
    const { workers, inspect, started } = setup();
    const progress: (number | undefined)[] = [];
    const job = inspect(({ percent }) => progress.push(percent));
    await started(1);
    job.cancel();
    expect(workers[0]?.closed).toBe(true);
    await expect(job.result).rejects.toMatchObject({ code: "cancelled" });
    const before = progress.length;
    workers[0]?.say({ type: "progress", progress: { stage: "working", percent: 50 } });
    workers[0]?.finish(1);
    expect(progress).toHaveLength(before);
  });

  it("never starts a job that was cancelled while waiting", async () => {
    const { workers, inspect, started } = setup();
    const first = inspect();
    const second = inspect();
    const third = inspect();
    await started(1);
    second.cancel();
    await expect(second.result).rejects.toMatchObject({ code: "cancelled" });
    workers[0]?.finish(1);
    await first.result;
    await started(2);
    workers[1]?.finish(3);
    await expect(third.result).resolves.toMatchObject({ pages: 3 });
    expect(workers).toHaveLength(2);
  });

  it("reports an engine that cannot load, then keeps working", async () => {
    let attempts = 0;
    const { workers, inspect, started } = setup(async () => {
      if (++attempts === 1) throw new Error("offline");
      return {} as WebAssembly.Module;
    });
    const first = inspect();
    const second = inspect();
    await expect(first.result).rejects.toMatchObject({ code: "engine-failed" });
    await started(1);
    workers[0]?.finish(2);
    await expect(second.result).resolves.toMatchObject({ pages: 2 });
  });
});
