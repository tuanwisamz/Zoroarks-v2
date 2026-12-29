"use client";

import { useState, type MouseEvent } from "react";
import { Choice, Help } from "@/components/Fields";
import { ToolScreen } from "@/components/ToolScreen";
import { resultName } from "@/lib/download/names";
import { plural } from "@/lib/files/format";
import { readyFiles, useFileList } from "@/lib/files/use-file-list";
import { task, useToolRun } from "@/lib/jobs/use-tool-run";

const sheets = { many: "One sheet for each table", one: "All tables on one sheet" };

export function ExcelTool() {
  const files = useFileList({ kind: "pdf-with-text" });
  const run = useToolRun(files);
  const ready = readyFiles(files.items);
  const [sheet, setSheet] = useState<keyof typeof sheets>("many");

  const begin = (event: MouseEvent) => {
    const jobs = ready.map(({ id, file, password }) => {
      const name = resultName(file.name, undefined, "xlsx");
      return task(
        { id, name, fileIds: [id] },
        { operation: "to-excel", input: { file, password }, oneSheet: sheet === "one" },
        ({ file: made, tables }) => ({ files: [{ name, file: made, measure: plural(tables, "table") }] }),
      );
    });
    run.start(event, jobs, `Looking for tables in ${plural(jobs.length, "PDF")}.`);
  };

  return (
    <ToolScreen
      title="PDF to Excel"
      description="Take the tables out of a PDF and work with the numbers."
      makes="workbook"
      files={files}
      run={run}
      list={{ label: "Files to turn into Excel", sortable: false }}
      zipName="workbooks.zip"
      options={
        <>
          <h2>Workbook</h2>
          {run.step.name === "editing" && <Choice label="Sheets" options={sheets} value={sheet} onChange={setSheet} />}
          <Help>Only tables are taken. Other text is left out.</Help>
          <Help>Compare the numbers with your PDF. Tables without lines are the hardest to read.</Help>
        </>
      }
      start={{ label: ready.length > 1 ? `Convert ${ready.length} PDFs` : "Convert to Excel", begin }}
    />
  );
}
