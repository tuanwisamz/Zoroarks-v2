"use client";

import { useMemo, useState, type MouseEvent } from "react";
import { Button } from "@/components/Button";
import { Choice, Help, Inline } from "@/components/Fields";
import { PageGrid, type Selection } from "@/components/PageGrid";
import { ToolScreen } from "@/components/ToolScreen";
import { resultName } from "@/lib/download/names";
import { plural } from "@/lib/files/format";
import { readyFiles, useFileList } from "@/lib/files/use-file-list";
import { task, useToolRun } from "@/lib/jobs/use-tool-run";
import { useFreshState } from "@/lib/pages/use-fresh-state";
import { usePreviews } from "@/lib/pages/use-previews";

const NONE: Selection = new Set();
const NO_TURNS: ReadonlyMap<number, number> = new Map();
const wholeFile = { "90": "To the right", "270": "To the left", "180": "Upside down" } as const;

/** One PDF shows its pages, to turn some of them. Several PDFs are turned as a whole. */
export function RotateTool() {
  const files = useFileList();
  const run = useToolRun(files);
  const ready = readyFiles(files.items);
  const pdf = files.items.length === 1 ? ready[0] : undefined;
  const editing = run.step.name === "editing";
  const previews = usePreviews(pdf, editing);
  const pages = pdf?.state.pages ?? 0;
  const [selected, setSelected] = useFreshState(pdf?.id, NONE);
  const [turns, setTurns] = useFreshState(pdf?.id, NO_TURNS);
  const [direction, setDirection] = useState<keyof typeof wholeFile>("90");
  const single = files.items.length <= 1;

  const all = useMemo(() => Array.from({ length: pages }, (_, page) => page), [pages]);
  const turn = (degrees: number) => {
    const chosen = selected.size > 0 ? [...selected] : all;
    setTurns((before) => {
      const next = new Map(before);
      for (const page of chosen) {
        const total = ((next.get(page) ?? 0) + degrees) % 360;
        if (total === 0) next.delete(page);
        else next.set(page, total);
      }
      return next;
    });
    run.announce(`${plural(chosen.length, "page")} turned to the ${degrees === 90 ? "right" : "left"}.`);
  };

  const begin = (event: MouseEvent) => {
    const jobs = ready.map(({ id, file, password }) => {
      const name = resultName(file.name, "rotated");
      const edit = { kind: "rotate", turns: pdf ? all.map((page) => turns.get(page) ?? 0) : Number(direction) } as const;
      return task({ id, name, fileIds: [id] }, { operation: "edit", input: { file, password }, edit }, (made) => ({ files: [{ ...made, name }] }));
    });
    run.start(event, jobs, `Rotating ${plural(jobs.length, "PDF")}.`);
  };

  return (
    <ToolScreen
      title="Rotate PDFs"
      description="Turn some pages of one PDF, or turn several PDFs at once."
      files={files}
      run={run}
      list={{ label: "Files to rotate", sortable: false }}
      zipName="rotated-pdfs.zip"
      options={
        single ? (
          <>
            <h2>Turn pages</h2>
            {pdf && editing && (
              <>
                <Help>{selected.size === 0 ? "No pages are selected, so all pages turn." : `${plural(selected.size, "selected page")} will turn.`}</Help>
                <Inline>
                  <Button icon="turn-left" aria-label="Turn left" onClick={() => turn(270)}>
                    Left
                  </Button>
                  <Button icon="turn-right" aria-label="Turn right" onClick={() => turn(90)}>
                    Right
                  </Button>
                </Inline>
                <div>
                  <Button
                    disabled={turns.size === 0}
                    onClick={() => {
                      setTurns(NO_TURNS);
                      run.announce("All pages are back as they were.");
                    }}
                  >
                    Undo all turns
                  </Button>
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <h2>Turn whole files</h2>
            {editing && <Choice label="Turn all pages" options={wholeFile} value={direction} onChange={setDirection} />}
            <Help>To turn only some pages, open one PDF at a time.</Help>
          </>
        )
      }
      start={{
        label: ready.length > 1 ? `Rotate ${ready.length} PDFs` : "Rotate PDF",
        hint: pdf && turns.size === 0 ? "Turn at least one page." : undefined,
        begin,
      }}
    >
      {pdf && editing && <PageGrid previews={previews} pages={pages} selected={selected} onSelect={setSelected} turns={turns} />}
    </ToolScreen>
  );
}
