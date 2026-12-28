"use client";

import { useCallback, useState, type Dispatch, type SetStateAction } from "react";

/** State that belongs to one file. Another file starts from the beginning. */
export function useFreshState<Value>(fileId: string | undefined, first: Value): [Value, Dispatch<SetStateAction<Value>>] {
  const [kept, setKept] = useState({ fileId, value: first });
  if (kept.fileId !== fileId) setKept({ fileId, value: first });
  const set = useCallback(
    (action: SetStateAction<Value>) =>
      setKept((before) => ({ ...before, value: typeof action === "function" ? (action as (value: Value) => Value)(before.value) : action })),
    [],
  );
  return [kept.fileId === fileId ? kept.value : first, set];
}
