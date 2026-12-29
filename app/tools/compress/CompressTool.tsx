"use client";

import { useState, type MouseEvent } from "react";
import { Choice, Help } from "@/components/Fields";
import { Summary } from "@/components/Summary";
import { ToolScreen } from "@/components/ToolScreen";
import type { CompressLevel } from "@/engines/mupdf/shrink-pictures";
import { resultName } from "@/lib/download/names";
import { formatSize, plural } from "@/lib/files/format";
import { readyFiles, useFileList } from "@/lib/files/use-file-list";
import { task, useToolRun } from "@/lib/jobs/use-tool-run";

const levels: Record<CompressLevel, string> = { low: "Low", medium: "Medium", high: "High" };
const levelHelp: Record<CompressLevel, string> = {
  low: "Pictures stay sharp enough for printing.",
  medium: "Pictures look good on a screen and on most printers.",
  high: "Smallest file. Pictures lose detail when you zoom in.",
};

export function CompressTool() {
  const files = useFileList();
  const run = useToolRun(files);
  const ready = readyFiles(files.items);
  const [level, setLevel] = useState<CompressLevel>("medium");

  const begin = (event: MouseEvent) => {
    const jobs = ready.map(({ id, file, password }) => {
      const name = resultName(file.name, "compressed");
      return task({ id, name, fileIds: [id] }, { operation: "compress", input: { file, password }, level }, (made) => ({
        files: [{ ...made, name, sizeBefore: file.size }],
      }));
    });
    run.start(event, jobs, `Compressing ${plural(jobs.length, "PDF")}.`);
  };

  return (
    <ToolScreen
      title="Compress PDFs"
      description="Make PDFs smaller by reducing the pictures in them. Text stays sharp."
      files={files}
      run={run}
      list={{ label: "Files to compress", sortable: false }}
      zipName="compressed-pdfs.zip"
      options={
        <>
          <h2>Smaller PDF</h2>
          {run.step.name === "editing" && (
            <>
              {ready.length > 0 && <Summary facts={{ "Size now": formatSize(ready.reduce((total, { file }) => total + file.size, 0)) }} />}
              <Choice label="Compression" options={levels} value={level} onChange={setLevel} />
              <Help>{levelHelp[level]}</Help>
              <Help>Black and white scans keep their quality, so they may hardly shrink.</Help>
            </>
          )}
        </>
      }
      start={{ label: ready.length > 1 ? `Compress ${ready.length} PDFs` : "Compress PDF", begin }}
    />
  );
}
