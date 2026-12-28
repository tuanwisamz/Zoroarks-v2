"use client";

import { useEffect, useState } from "react";
import type { FileItem } from "@/lib/files/use-file-list";
import { PreviewSession } from "./preview-session";

/** Opens a PDF for previews while it is needed. A running job gets all the memory, so previews then close. */
export function usePreviews(item: FileItem | undefined, active: boolean): PreviewSession | undefined {
  const [session, setSession] = useState<PreviewSession>();
  const file = active && item?.state.status === "ready" ? item.file : undefined;
  const password = item?.password;
  useEffect(() => {
    if (!file) return;
    const opened = new PreviewSession(file, password);
    // The worker lives outside React, so it can only be started and handed over here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSession(opened);
    return () => {
      opened.close();
      setSession(undefined);
    };
  }, [file, password]);
  return session;
}
