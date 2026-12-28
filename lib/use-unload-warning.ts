"use client";

import { useEffect } from "react";

/** Makes the browser ask before the tab is closed or reloaded, because that stops the job. */
export function useUnloadWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [active]);
}
