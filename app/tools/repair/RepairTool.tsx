"use client";

import type { MouseEvent } from "react";
import { Help } from "@/components/Fields";
import { ToolScreen } from "@/components/ToolScreen";
import { resultName } from "@/lib/download/names";
import { plural } from "@/lib/files/format";
import { readyFiles, useFileList } from "@/lib/files/use-file-list";
import { task, useToolRun, type Note } from "@/lib/jobs/use-tool-run";

function repairNote({ pages, damaged, emptyPages }: { pages: number; damaged: boolean; emptyPages: number }): Note {
  if (!damaged) return { kind: "info", title: "No damage was found.", text: "This is a clean copy with the same pages." };
  if (emptyPages > 0) {
    return {
      kind: "warning",
      title: `${plural(emptyPages, "page")} came back empty.`,
      text: `The content of ${emptyPages === 1 ? "that page" : "those pages"} is gone from the damaged file.`,
    };
  }
  return {
    kind: "warning",
    title: `${plural(pages, "page")} could be recovered.`,
    text: "Check that nothing is missing. Pages that are gone from the damaged file cannot be brought back.",
  };
}

export function RepairTool() {
  const files = useFileList({ kind: "damaged-pdf" });
  const run = useToolRun(files);
  const ready = readyFiles(files.items);

  const begin = (event: MouseEvent) => {
    const jobs = ready.map(({ id, file, password }) => {
      const name = resultName(file.name, "repaired");
      return task({ id, name, fileIds: [id] }, { operation: "repair", input: { file, password } }, ({ file: made, pages, ...found }) => ({
        files: [{ name, file: made, pages, notes: [repairNote({ pages, ...found })] }],
      }));
    });
    run.start(event, jobs, `Repairing ${plural(jobs.length, "PDF")}.`);
  };

  return (
    <ToolScreen
      title="Repair PDFs"
      description="Recover the pages of a PDF that does not open or shows errors."
      files={files}
      run={run}
      list={{ label: "Files to repair", sortable: false }}
      zipName="repaired-pdfs.zip"
      options={
        <>
          <h2>Repaired PDF</h2>
          <Help>You get a new PDF with every page that can still be found. Your damaged file stays as it is, so keep it.</Help>
        </>
      }
      start={{ label: ready.length > 1 ? `Repair ${ready.length} PDFs` : "Repair PDF", begin }}
    />
  );
}
