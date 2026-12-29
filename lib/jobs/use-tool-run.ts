"use client";

import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from "react";
import { JobError, toJobError, type ProblemCode } from "@/engines/errors";
import { downloadFile, type NamedFile } from "@/lib/download/save";
import type { FileList } from "@/lib/files/use-file-list";
import { plural } from "@/lib/files/format";
import { problems, worthRetrying } from "@/lib/messages";
import { useUnloadWarning } from "@/lib/use-unload-warning";
import type { Job, JobProgress, Operation, Operations } from "./protocol";
import { jobQueue } from "./shared-queue";

/** One job of a tool. Most tools run one job for each file. */
export interface Task {
  id: string;
  /** Shown while the job runs. */
  name: string;
  /** The files this job reads, in the order the job got them. */
  fileIds: string[];
  /** Starts the job. Use task() to make this. */
  run: (onProgress: (progress: JobProgress) => void) => { result: Promise<TaskResult>; cancel: () => void };
}

/** Something the user should know about a finished file. */
export interface Note {
  kind: "info" | "warning";
  title: string;
  text?: string;
}

/** What is shown about a finished file, next to its size. */
interface FileDetails {
  name: string;
  /** Pages of a PDF. */
  pages?: number;
  /** Width and height of a photo. */
  measure?: string;
  /** The size of the original, when the point is to make it smaller. */
  sizeBefore?: number;
  notes?: Note[];
}

interface TaskResult {
  files: (FileDetails & { file: Blob })[];
}

/** Joins a job with the way its result becomes named files. */
export function task<Name extends Operation>(
  about: Omit<Task, "run">,
  job: Extract<Job, { operation: Name }>,
  toResult: (result: Operations[Name]["result"]) => TaskResult,
  /** Adds what the job still needs, right before it starts. */
  prepare?: (job: Extract<Job, { operation: Name }>) => Promise<Extract<Job, { operation: Name }>>,
): Task {
  return {
    ...about,
    run(onProgress) {
      const { result, cancel } = jobQueue.run(job, onProgress, prepare);
      return { result: result.then(toResult), cancel };
    },
  };
}

export interface OutputFacts extends FileDetails {
  size: number;
}

export type TaskState =
  | { status: "working"; progress: JobProgress }
  | { status: "done"; outputs: OutputFacts[] }
  | { status: "failed"; code: ProblemCode };

export interface TaskView {
  id: string;
  name: string;
  state: TaskState;
}

export type RunStep = { name: "editing"; problem?: ProblemCode } | { name: "working"; tasks: TaskView[] } | { name: "done"; tasks: TaskView[] };

/** A second click of a double-click must not cancel the job it just started. */
const DOUBLE_CLICK_MS = 500;

/** The path every tool follows: change things, run the jobs, download, start again. */
export function useToolRun(files: FileList) {
  const [step, setStep] = useState<RunStep>({ name: "editing" });
  const [announcement, announce] = useState("");
  /** How much of the ZIP is packed, or undefined while no ZIP is being made. */
  const [packing, setPacking] = useState<number>();
  const [packingProblem, setPackingProblem] = useState<ProblemCode>();
  // Not in the state: React keeps the previous state for a while, and with it up to gigabytes of memory.
  const outputs = useRef(new Map<string, NamedFile[]>());
  const cancels = useRef(new Map<string, () => void>());
  const startedAt = useRef(0);
  const { fail, forgetPasswords, clear } = files;

  useUnloadWarning(step.name === "working" || packing !== undefined);
  useEffect(() => {
    const running = cancels.current;
    return () => running.forEach((cancel) => cancel());
  }, []);

  const start = (event: SyntheticEvent, tasks: Task[], words: string) => {
    startedAt.current = event.timeStamp;
    outputs.current.clear();
    setPackingProblem(undefined);
    setStep({
      name: "working",
      tasks: tasks.map(({ id, name }) => ({ id, name, state: { status: "working", progress: { stage: "waiting", percent: 0 } } })),
    });
    announce(words);

    const problemsFound = new Map<string, { task: Task; error: JobError }>();
    let left = tasks.length;
    const update = (id: string, state: TaskState) =>
      setStep((current) =>
        current.name === "working" ? { name: "working", tasks: current.tasks.map((view) => (view.id === id ? { ...view, state } : view)) } : current,
      );

    const finish = () => {
      if (outputs.current.size > 0) {
        setStep((current) => (current.name === "working" ? { name: "done", tasks: current.tasks } : current));
        const names = [...outputs.current.values()].flat();
        announce(names.length === 1 ? `${names[0]?.name} is ready to download.` : `${plural(names.length, "file")} are ready to download.`);
        forgetPasswords();
        return;
      }
      // Nothing was made, so go back. A problem with one file is shown in the row of that file.
      let general: ProblemCode | undefined;
      let words = problems.cancelled.cause;
      for (const { task: failed, error } of problemsFound.values()) {
        if (error.code === "cancelled") continue;
        words = problems[error.code].cause;
        const canRetry = tasks.length === 1 && worthRetrying.has(error.code);
        const culprit = error.item !== undefined ? failed.fileIds[error.item] : failed.fileIds.length === 1 && !canRetry ? failed.fileIds[0] : undefined;
        if (culprit) fail(culprit, error.code);
        else general = error.code;
      }
      setStep({ name: "editing", problem: general });
      announce(words);
    };

    for (const each of tasks) {
      const job = each.run((progress) => update(each.id, { status: "working", progress }));
      cancels.current.set(each.id, job.cancel);
      job.result
        .then(({ files: made }) => {
          outputs.current.set(each.id, made.map(({ name, file }) => ({ name, file })));
          update(each.id, { status: "done", outputs: made.map(({ file, ...details }) => ({ ...details, size: file.size })) });
        })
        .catch((error: unknown) => {
          const problem = toJobError(error);
          problemsFound.set(each.id, { task: each, error: problem });
          update(each.id, { status: "failed", code: problem.code });
        })
        .finally(() => {
          // A finished job still holds its result, so let go of it.
          cancels.current.delete(each.id);
          if (--left === 0) finish();
        });
    }
  };

  const cancel = (event: SyntheticEvent) => {
    if (event.timeStamp - startedAt.current <= DOUBLE_CLICK_MS) return;
    // Files that are already finished can still be downloaded.
    [...cancels.current.values()].forEach((stop) => stop());
  };

  const startAgain = () => {
    cancels.current.forEach((stop) => stop());
    outputs.current.clear();
    clear();
    setPackingProblem(undefined);
    setStep({ name: "editing" });
    announce("");
  };

  const download = useCallback((taskId: string, index: number) => {
    const file = outputs.current.get(taskId)?.[index];
    if (file) downloadFile(file);
  }, []);

  const downloadAll = (zipName: string) => {
    if (packing !== undefined) return;
    setPacking(0);
    setPackingProblem(undefined);
    const job = jobQueue.run({ operation: "zip", files: [...outputs.current.values()].flat() }, ({ stage, percent }) => {
      if (stage === "packing") setPacking(percent ?? 0);
    });
    cancels.current.set("zip", job.cancel);
    job.result
      .then(({ file }) => {
        downloadFile({ name: zipName, file });
        announce(`${zipName} is downloading.`);
      })
      .catch((error: unknown) => {
        const { code } = toJobError(error);
        if (code !== "cancelled") {
          setPackingProblem(code);
          announce(problems[code].cause);
        }
      })
      .finally(() => {
        cancels.current.delete("zip");
        setPacking(undefined);
      });
  };

  return { step, announcement, announce, start, cancel, startAgain, download, downloadAll, packing, packingProblem };
}

export type ToolRun = ReturnType<typeof useToolRun>;
