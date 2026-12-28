"use client";

import { readyFiles, useFileList } from "@/lib/files/use-file-list";
import { useToolRun } from "@/lib/jobs/use-tool-run";
import { usePreviews } from "./use-previews";

/** What every tool for the pages of one PDF starts with. */
export function useOnePdf() {
  const files = useFileList({ one: true });
  const run = useToolRun(files);
  const [pdf] = readyFiles(files.items);
  const editing = run.step.name === "editing";
  const previews = usePreviews(pdf, editing);
  return { files, run, pdf, previews, editing, pages: pdf?.state.pages ?? 0 };
}
