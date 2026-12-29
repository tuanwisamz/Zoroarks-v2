"use client";

import type { MouseEvent } from "react";
import { Help } from "@/components/Fields";
import { ToolScreen } from "@/components/ToolScreen";
import type { PythonFacts } from "@/engines/pymupdf/convert";
import { resultName } from "@/lib/download/names";
import { pageList, plural } from "@/lib/files/format";
import { scannedNote } from "@/lib/files/scanned-note";
import { readyFiles, useFileList } from "@/lib/files/use-file-list";
import { task, useToolRun, type Note } from "@/lib/jobs/use-tool-run";

function notesFor({ boxes, pictures, scanned }: PythonFacts["to-word"]): Note[] {
  const notes: Note[] = [];
  if (scanned.length > 0) notes.push(scannedNote(scanned));
  if (pictures.length > 0) {
    const one = pictures.length === 1;
    notes.push({
      kind: "warning",
      title: `${pageList(pictures)} ${one ? "became a picture" : "became pictures"}.`,
      text: `The PDF does not say which letters ${one ? "it holds" : "they hold"}, so the text cannot be edited.`,
    });
  }
  if (boxes.length > 0) {
    notes.push({
      kind: "info",
      title: `${pageList(boxes)} ${boxes.length === 1 ? "has" : "have"} text in separate boxes.`,
      text: "The layout was too complex for normal text. You can still edit the words in the boxes.",
    });
  }
  return notes;
}

export function WordTool() {
  const files = useFileList({ kind: "pdf-or-scan" });
  const run = useToolRun(files);
  const ready = readyFiles(files.items);

  const begin = (event: MouseEvent) => {
    const jobs = ready.map(({ id, file, password }) => {
      const name = resultName(file.name, undefined, "docx");
      return task({ id, name, fileIds: [id] }, { operation: "to-word", input: { file, password } }, ({ file: made, ...found }) => ({
        files: [{ name, file: made, pages: found.pages, notes: notesFor(found) }],
      }));
    });
    run.start(event, jobs, `Turning ${plural(jobs.length, "PDF")} into Word.`);
  };

  return (
    <ToolScreen
      title="PDF to Word"
      description="Turn PDFs into Word documents you can edit."
      makes="Word document"
      files={files}
      run={run}
      list={{ label: "Files to turn into Word", sortable: false }}
      zipName="word-documents.zip"
      options={
        <>
          <h2>Word document</h2>
          <Help>Text, pictures and tables stay editable, and every page keeps its place.</Help>
          <Help>Charts, drawings and formulas become pictures.</Help>
          <Help>Compare the new document with your PDF before you use it.</Help>
        </>
      }
      start={{ label: ready.length > 1 ? `Convert ${ready.length} PDFs` : "Convert to Word", begin }}
    />
  );
}
