"use client";

import type { MouseEvent } from "react";
import { Help } from "@/components/Fields";
import { ToolScreen } from "@/components/ToolScreen";
import { resultName } from "@/lib/download/names";
import { pageList, plural } from "@/lib/files/format";
import { readyFiles, useFileList } from "@/lib/files/use-file-list";
import { task, useToolRun, type Note } from "@/lib/jobs/use-tool-run";

const scanNote = (scans: number[]): Note => ({
  kind: "warning",
  title: scans.length === 1 ? `${pageList(scans)} is a scan, so its slide is only a picture.` : `${pageList(scans)} are scans, so their slides are only pictures.`,
  text: "The words on them cannot be edited.",
});

const flatNote = (flat: number): Note => ({
  kind: "info",
  title: flat === 1 ? "The artwork of one slide is a single picture." : `The artwork of ${flat} slides is a single picture each.`,
  text: "It was too complex to take apart. You can still edit the text on top of it.",
});

export function PowerPointTool() {
  const files = useFileList({ kind: "pdf-or-scan" });
  const run = useToolRun(files);
  const ready = readyFiles(files.items);

  const begin = (event: MouseEvent) => {
    const jobs = ready.map(({ id, file, password }) => {
      const name = resultName(file.name, undefined, "pptx");
      return task({ id, name, fileIds: [id] }, { operation: "to-powerpoint", input: { file, password } }, ({ file: made, pages, flat, scans }) => ({
        files: [{ name, file: made, measure: plural(pages, "slide"), notes: [...(scans.length > 0 ? [scanNote(scans)] : []), ...(flat > 0 ? [flatNote(flat)] : [])] }],
      }));
    });
    run.start(event, jobs, `Turning ${plural(jobs.length, "PDF")} into PowerPoint.`);
  };

  return (
    <ToolScreen
      title="PDF to PowerPoint"
      description="Turn every page of a PDF into a slide you can edit."
      makes="presentation"
      files={files}
      run={run}
      list={{ label: "Files to turn into PowerPoint", sortable: false }}
      zipName="presentations.zip"
      options={
        <>
          <h2>Presentation</h2>
          <Help>One page becomes one slide. Text, pictures and simple shapes can be edited.</Help>
          <Help>Animations and speaker notes are not in a PDF, so they cannot come back.</Help>
        </>
      }
      start={{ label: ready.length > 1 ? `Convert ${ready.length} PDFs` : "Convert to PowerPoint", begin }}
    />
  );
}
