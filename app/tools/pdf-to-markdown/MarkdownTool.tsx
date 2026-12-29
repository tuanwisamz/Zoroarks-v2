"use client";

import type { MouseEvent } from "react";
import { Help } from "@/components/Fields";
import { ToolScreen } from "@/components/ToolScreen";
import { resultName } from "@/lib/download/names";
import { pageList, plural } from "@/lib/files/format";
import { scannedNote } from "@/lib/files/scanned-note";
import { readyFiles, useFileList } from "@/lib/files/use-file-list";
import { task, useToolRun, type Note } from "@/lib/jobs/use-tool-run";

const emptyNote = (empty: number[]): Note => ({
  kind: "warning",
  title: `${pageList(empty)} ${empty.length === 1 ? "holds" : "hold"} no text.`,
  text: `Nothing from ${empty.length === 1 ? "that page" : "those pages"} is in the new file.`,
});

export function MarkdownTool() {
  const files = useFileList({ kind: "pdf-with-text" });
  const run = useToolRun(files);
  const ready = readyFiles(files.items);

  const begin = (event: MouseEvent) => {
    const jobs = ready.map(({ id, file, password }) => {
      const name = resultName(file.name, undefined, "md");
      return task({ id, name, fileIds: [id] }, { operation: "to-markdown", input: { file, password } }, ({ file: made, empty, scanned }) => ({
        files: [{ name, file: made, notes: [...(scanned.length > 0 ? [scannedNote(scanned)] : []), ...(empty.length > 0 ? [emptyNote(empty)] : [])] }],
      }));
    });
    run.start(event, jobs, `Turning ${plural(jobs.length, "PDF")} into Markdown.`);
  };

  return (
    <ToolScreen
      title="PDF to Markdown"
      description="Get the text of a PDF as clean Markdown, for notes, websites and AI tools."
      makes="Markdown file"
      files={files}
      run={run}
      list={{ label: "Files to turn into Markdown", sortable: false }}
      zipName="markdown-files.zip"
      options={
        <>
          <h2>Markdown file</h2>
          <Help>Headings, lists, tables, links, bold and italic text are kept.</Help>
          <Help>Pictures, page numbers and the lines that repeat on every page are left out.</Help>
        </>
      }
      start={{ label: ready.length > 1 ? `Convert ${ready.length} PDFs` : "Convert to Markdown", begin }}
    />
  );
}
