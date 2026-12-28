"use client";

import type { MouseEvent } from "react";
import { Help } from "@/components/Fields";
import { PageGrid, type Selection } from "@/components/PageGrid";
import { Summary } from "@/components/Summary";
import { ToolScreen } from "@/components/ToolScreen";
import { resultName } from "@/lib/download/names";
import { plural } from "@/lib/files/format";
import { task } from "@/lib/jobs/use-tool-run";
import { useFreshState } from "@/lib/pages/use-fresh-state";
import { useOnePdf } from "@/lib/pages/use-one-pdf";

const NONE: Selection = new Set();

export function RemoveTool() {
  const { files, run, pdf, previews, editing, pages } = useOnePdf();
  const [removed, setRemoved] = useFreshState(pdf?.id, NONE);
  const left = pages - removed.size;

  const begin = (event: MouseEvent) => {
    if (!pdf) return;
    const { id, file, password } = pdf;
    const name = resultName(file.name, "pages-removed");
    const kept = Array.from({ length: pages }, (_, page) => page).filter((page) => !removed.has(page));
    const job = task({ id, name, fileIds: [id] }, { operation: "pick", input: { file, password }, groups: [kept] }, (result) => ({
      files: result.files.map((made) => ({ ...made, name })),
    }));
    run.start(event, [job], `Removing ${plural(removed.size, "page")}.`);
  };

  return (
    <ToolScreen
      title="Remove pages"
      description="Choose the pages you do not need. The rest becomes a new PDF."
      files={files}
      run={run}
      options={
        <>
          <h2>New PDF</h2>
          <Summary facts={{ "Pages to remove": removed.size, "Pages left": left }} />
          <Help>Click a page to remove it. Hold Shift and click to choose several in a row.</Help>
        </>
      }
      start={{
        label: removed.size === 0 ? "Remove pages" : `Remove ${plural(removed.size, "page")}`,
        hint: removed.size === 0 ? "Choose at least one page." : left === 0 ? "Keep at least one page." : undefined,
        begin,
      }}
    >
      {pdf && editing && <PageGrid previews={previews} pages={pages} selected={removed} onSelect={setRemoved} selectedLabel="Will be removed" />}
    </ToolScreen>
  );
}
