"use client";

import { useState, type MouseEvent } from "react";
import { Choice, Help, TextField, wholeNumber } from "@/components/Fields";
import { Summary } from "@/components/Summary";
import { ToolScreen } from "@/components/ToolScreen";
import { resultName, uniqueNames } from "@/lib/download/names";
import { plural } from "@/lib/files/format";
import { readyFiles, useFileList } from "@/lib/files/use-file-list";
import { task, useToolRun } from "@/lib/jobs/use-tool-run";
import { everyFewPages, pagesLeftOut, positionsIn, rangeText, readRanges, type RangeProblem } from "@/lib/pages/ranges";

const ways = { ranges: "By page range", every: "Every few pages" } as const;
const MOST_PAGES = 100_000;
/** Keeps "11-14" on one line. */
const NO_BREAK = "\u2060";

function explain(problem: RangeProblem): string | undefined {
  switch (problem.kind) {
    case "empty":
      return undefined;
    case "zero":
      return "Pages start at 1.";
    case "backwards":
      return `"${problem.part}" runs backwards. Put the lower number first.`;
    case "unclear":
      return `"${problem.part}" is not a page range. Write it like 1-3 or 5.`;
  }
}

export function SplitTool() {
  const files = useFileList();
  const run = useToolRun(files);
  const ready = readyFiles(files.items);
  const [way, setWay] = useState<keyof typeof ways>("ranges");
  const [text, setText] = useState("");
  const [every, setEvery] = useState("1");

  const read = readRanges(text);
  const size = wholeNumber(every, 1, MOST_PAGES);
  const highest = "ranges" in read ? Math.max(...read.ranges.map(([, last]) => last)) : 0;
  const tooShort = way === "ranges" ? ready.find(({ state }) => state.pages < highest) : undefined;
  const rangesFor = (pages: number) => (way === "ranges" ? ("ranges" in read ? read.ranges : []) : size ? everyFewPages(pages, size) : []);

  const problem =
    "problem" in read ? explain(read.problem) : tooShort ? `${ready.length > 1 ? tooShort.file.name : "This PDF"} has only ${plural(tooShort.state.pages, "page")}.` : undefined;
  const newFiles = ready.reduce((total, { state }) => total + rangesFor(state.pages).length, 0);
  const [only] = ready;
  const unused = way === "ranges" && ready.length === 1 && only && "ranges" in read && !tooShort ? pagesLeftOut(read.ranges, only.state.pages) : [];

  let hint: string | undefined;
  if (way === "ranges" && ("problem" in read || tooShort)) hint = problem ? "Correct the page ranges first." : "Type the pages for each new PDF.";
  else if (way === "every" && size === undefined) hint = "Type how many pages each new PDF gets.";
  else if (way === "every" && size !== undefined && ready.every(({ state }) => state.pages <= size)) hint = "That is the whole PDF. Choose fewer pages.";

  const begin = (event: MouseEvent) => {
    const jobs = ready.map(({ id, file, password, state }) => {
      const ranges = rangesFor(state.pages);
      const names = uniqueNames(ranges.map((range) => resultName(file.name, `${range[0] === range[1] ? "page" : "pages"}-${rangeText(range)}`)));
      return task(
        { id, name: file.name, fileIds: [id] },
        { operation: "pick", input: { file, password }, groups: ranges.map(positionsIn) },
        (result) => ({ files: result.files.map((made, index) => ({ ...made, name: names[index] ?? file.name })) }),
      );
    });
    run.start(event, jobs, `Splitting ${plural(jobs.length, "PDF")}.`);
  };

  return (
    <ToolScreen
      title="Split PDFs"
      description="Cut a PDF into smaller ones, by page range or every few pages."
      files={files}
      run={run}
      list={{ label: "Files to split", sortable: false }}
      zipName={only && ready.length === 1 ? resultName(only.file.name, "split", "zip") : "split-pdfs.zip"}
      options={
        <>
          <h2>Split</h2>
          {run.step.name === "editing" && (
            <>
              <Choice label="How to split" options={ways} value={way} onChange={setWay} />
              {way === "ranges" ? (
                <TextField label="Page ranges" value={text} onChange={setText} problem={problem} help="Each range becomes its own PDF. Example: 1-3, 5, 8-10" />
              ) : (
                <TextField
                  label="Pages in each PDF"
                  value={every}
                  onChange={setEvery}
                  numeric
                  problem={every && size === undefined ? "Type a whole number, 1 or higher." : undefined}
                />
              )}
              {ready.length > 1 && <Help>Every file is split in the same way.</Help>}
              {unused.length > 0 && <Help>Not in any range, so left out: {unused.map(rangeText).join(", ").replaceAll("-", NO_BREAK + "-" + NO_BREAK)}</Help>}
            </>
          )}
          <Summary facts={{ "New PDFs": hint ? 0 : newFiles }} />
        </>
      }
      start={{ label: ready.length > 1 ? `Split ${ready.length} PDFs` : "Split PDF", hint, begin }}
    />
  );
}
