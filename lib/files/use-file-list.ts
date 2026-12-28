"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { toJobError, type ProblemCode } from "@/engines/errors";
import { pdfQueue } from "@/lib/jobs/pdf-queue";
import { LARGE_FILE_BYTES } from "./limits";
import { setWaitingFiles, waitingFiles } from "./waiting-files";

export type FileState =
  | { status: "checking" }
  /** Waits for the user, because it may be too large for the browser. */
  | { status: "large" }
  | { status: "locked"; wrong: boolean; checking: boolean }
  | { status: "ready"; pages: number; repaired: boolean }
  | { status: "failed"; code: ProblemCode };

export interface FileItem {
  id: string;
  file: File;
  /** Kept in memory only, and dropped when the job is done. */
  password?: string;
  state: FileState;
}

type Change =
  | { type: "add"; items: FileItem[] }
  | { type: "state"; id: string; state: FileState; password?: string }
  | { type: "move"; id: string; to: number }
  | { type: "remove"; id: string }
  | { type: "forget-passwords" }
  | { type: "clear" };

export function changeFiles(items: FileItem[], change: Change): FileItem[] {
  switch (change.type) {
    case "add":
      return [...items, ...change.items];
    case "state":
      return items.map((item) =>
        item.id === change.id ? { ...item, state: change.state, password: change.password ?? item.password } : item,
      );
    case "move": {
      const from = items.findIndex((item) => item.id === change.id);
      const moved = items[from];
      if (!moved || change.to < 0 || change.to >= items.length) return items;
      const rest = items.filter((item) => item !== moved);
      return [...rest.slice(0, change.to), moved, ...rest.slice(change.to)];
    }
    case "remove":
      return items.filter((item) => item.id !== change.id);
    case "forget-passwords":
      return items.map(({ id, file, state }) => ({ id, file, state }));
    case "clear":
      return [];
  }
}

let lastId = 0;

const newItem = (file: File): FileItem => ({
  id: `file-${++lastId}`,
  file,
  state: { status: file.size > LARGE_FILE_BYTES ? "large" : "checking" },
});

/** The files of one tool: adding, checking, unlocking, ordering and removing. */
export function useFileList() {
  const [arrived] = useState(() => waitingFiles().map(newItem));
  const [items, change] = useReducer(changeFiles, arrived);
  const checks = useRef(new Map<string, () => void>());

  const startCheck = useCallback((id: string, file: File, password?: string) => {
    checks.current.get(id)?.();
    const job = pdfQueue.run({ operation: "inspect", input: { file, password } });
    checks.current.set(id, job.cancel);
    job.result
      .then(({ locked, pages, repaired }) => {
        if (locked) change({ type: "state", id, state: { status: "locked", wrong: false, checking: false } });
        else change({ type: "state", id, state: { status: "ready", pages, repaired }, password });
      })
      .catch((error: unknown) => {
        const { code } = toJobError(error);
        if (code === "cancelled") return;
        if (code === "wrong-password") change({ type: "state", id, state: { status: "locked", wrong: true, checking: false } });
        else change({ type: "state", id, state: { status: "failed", code } });
      });
  }, []);

  const stopChecks = useCallback(() => {
    checks.current.forEach((cancel) => cancel());
    checks.current.clear();
  }, []);

  const startChecks = useCallback(
    (added: FileItem[]) => {
      for (const { id, file, state } of added) if (state.status === "checking") startCheck(id, file);
    },
    [startCheck],
  );

  // Development mode runs this twice, so it must be able to start the same checks again.
  useEffect(() => {
    setWaitingFiles([]);
    startChecks(arrived);
    return stopChecks;
  }, [arrived, startChecks, stopChecks]);

  const add = useCallback(
    (files: File[]) => {
      const added = files.map(newItem);
      change({ type: "add", items: added });
      startChecks(added);
    },
    [startChecks],
  );

  const remove = useCallback((id: string) => {
    checks.current.get(id)?.();
    checks.current.delete(id);
    change({ type: "remove", id });
  }, []);

  return {
    items,
    add,
    /** Checks a file again: after "Continue", "Try again" or a password. */
    check: useCallback(
      ({ id, file }: FileItem, password?: string) => {
        change({
          type: "state",
          id,
          state: password === undefined ? { status: "checking" } : { status: "locked", wrong: false, checking: true },
        });
        startCheck(id, file, password);
      },
      [startCheck],
    ),
    move: useCallback((id: string, to: number) => change({ type: "move", id, to }), []),
    remove,
    fail: useCallback((id: string, code: ProblemCode) => change({ type: "state", id, state: { status: "failed", code } }), []),
    forgetPasswords: useCallback(() => change({ type: "forget-passwords" }), []),
    clear: useCallback(() => {
      stopChecks();
      change({ type: "clear" });
    }, [stopChecks]),
  };
}

export type FileList = ReturnType<typeof useFileList>;
