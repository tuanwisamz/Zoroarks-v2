"use client";

import { useState, type MouseEvent } from "react";
import { Choice, Help, TextField, wholeNumber } from "@/components/Fields";
import { ToolScreen } from "@/components/ToolScreen";
import type { NumberPlace } from "@/engines/mupdf/edit-pages";
import { resultName } from "@/lib/download/names";
import { plural } from "@/lib/files/format";
import { readyFiles, useFileList } from "@/lib/files/use-file-list";
import { task, useToolRun } from "@/lib/jobs/use-tool-run";
import styles from "./NumbersTool.module.css";

const places: Record<NumberPlace, string> = {
  "top-left": "Top left",
  "top-center": "Top center",
  "top-right": "Top right",
  "bottom-left": "Bottom left",
  "bottom-center": "Bottom center",
  "bottom-right": "Bottom right",
};
const sizes = { "9": "Small", "12": "Medium", "16": "Large" } as const;
const HIGHEST = 1_000_000;

export function NumbersTool() {
  const files = useFileList();
  const run = useToolRun(files);
  const ready = readyFiles(files.items);
  const [place, setPlace] = useState<NumberPlace>("bottom-center");
  const [size, setSize] = useState<keyof typeof sizes>("12");
  const [firstText, setFirstText] = useState("1");
  const first = wholeNumber(firstText, 0, HIGHEST);

  const begin = (event: MouseEvent) => {
    const jobs = ready.map(({ id, file, password }) => {
      const name = resultName(file.name, "numbered");
      const edit = { kind: "number", place, size: Number(size), first: first ?? 1 } as const;
      return task({ id, name, fileIds: [id] }, { operation: "edit", input: { file, password }, edit }, (made) => ({ files: [{ ...made, name }] }));
    });
    run.start(event, jobs, `Adding numbers to ${plural(jobs.length, "PDF")}.`);
  };

  return (
    <ToolScreen
      title="Add page numbers"
      description="Put a number on every page. Choose its place, its size and where to start."
      files={files}
      run={run}
      list={{ label: "Files to number", sortable: false }}
      zipName="numbered-pdfs.zip"
      options={
        <>
          <h2>Page numbers</h2>
          {run.step.name === "editing" && (
            <>
              <fieldset className={styles.places}>
                <legend>Position</legend>
                <div className={styles.paper}>
                  {(Object.keys(places) as NumberPlace[]).map((option) => (
                    <label key={option} className={styles.place} data-edge={option.split("-")[0]} title={places[option]}>
                      <input type="radio" name="place" aria-label={places[option]} checked={option === place} onChange={() => setPlace(option)} />
                      {option === place ? <span aria-hidden="true">{(first ?? 1) < 1000 ? (first ?? 1) : "#"}</span> : <span className={styles.dot} />}
                    </label>
                  ))}
                </div>
                <p className={styles.chosen}>{places[place]}</p>
              </fieldset>
              <Choice label="Size" row options={sizes} value={size} onChange={setSize} />
              <TextField
                label="First number"
                value={firstText}
                onChange={setFirstText}
                numeric
                problem={firstText && first === undefined ? "Type a whole number, 0 or higher." : undefined}
              />
              {ready.length > 1 && <Help>Every file starts at this number.</Help>}
            </>
          )}
        </>
      }
      start={{
        label: ready.length > 1 ? `Number ${ready.length} PDFs` : "Add page numbers",
        hint: first === undefined ? "Type the first number." : undefined,
        begin,
      }}
    />
  );
}
