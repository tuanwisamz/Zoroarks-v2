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

export function ExtractTool() {
  const { files, run, pdf, previews, editing, pages } = useOnePdf();
  const [chosen, setChosen] = useFreshState(pdf?.id, NONE);

  const begin = (event: MouseEvent) => {
    if (!pdf) return;
    const { id, file, password } = pdf;
    const name = resultName(file.name, "extracted");
    const kept = [...chosen].sort((a, b) => a - b);
    const job = task({ id, name, fileIds: [id] }, { operation: "pick", input: { file, password }, groups: [kept] }, (result) => ({
      files: result.files.map((made) => ({ ...made, name })),
    }));
    run.start(event, [job], `Extracting ${plural(chosen.size, "page")}.`);
  };

  return (
    <ToolScreen
      title="Extract pages"
      description="Choose the pages you want. They become a new PDF, in the same order."
      files={files}
      run={run}
      options={
        <>
          <h2>New PDF</h2>
          <Summary facts={{ Pages: chosen.size }} />
          <Help>Click a page to choose it. Hold Shift and click to choose several in a row.</Help>
        </>
      }
      start={{
        label: chosen.size === 0 ? "Extract pages" : `Extract ${plural(chosen.size, "page")}`,
        hint: chosen.size === 0 ? "Choose at least one page." : undefined,
        begin,
      }}
    >
      {pdf && editing && <PageGrid previews={previews} pages={pages} selected={chosen} onSelect={setChosen} />}
    </ToolScreen>
  );
}
