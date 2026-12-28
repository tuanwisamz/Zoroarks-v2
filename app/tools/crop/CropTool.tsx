"use client";

import { useState, type MouseEvent } from "react";
import { Button } from "@/components/Button";
import { Choice, Help } from "@/components/Fields";
import { Message } from "@/components/Message";
import { Summary } from "@/components/Summary";
import { ToolScreen } from "@/components/ToolScreen";
import { resultName } from "@/lib/download/names";
import { task } from "@/lib/jobs/use-tool-run";
import { isWholePage, trimmed, WHOLE_PAGE } from "@/lib/pages/frame";
import { useFreshState } from "@/lib/pages/use-fresh-state";
import { useOnePdf } from "@/lib/pages/use-one-pdf";
import { CropStage } from "./CropStage";

export function CropTool() {
  const { files, run, pdf, previews, editing, pages } = useOnePdf();
  const [frame, setFrame] = useFreshState(pdf?.id, WHOLE_PAGE);
  const [page, setPage] = useFreshState(pdf?.id, 0);
  const [scope, setScope] = useState<"all" | "one">("all");
  const whole = isWholePage(frame);

  const begin = (event: MouseEvent) => {
    if (!pdf) return;
    const { id, file, password } = pdf;
    const name = resultName(file.name, "cropped");
    const edit = { kind: "crop", frame, pages: scope === "one" ? [page] : undefined } as const;
    const job = task({ id, name, fileIds: [id] }, { operation: "edit", input: { file, password }, edit }, (made) => ({ files: [{ ...made, name }] }));
    run.start(event, [job], "Cropping the PDF.");
  };

  return (
    <ToolScreen
      title="Crop a PDF"
      description="Set the frame around the part of the page you want to show."
      files={files}
      run={run}
      options={
        <>
          <h2>Crop</h2>
          {pdf && editing && (
            <>
              {pages > 1 && <Choice label="Pages to crop" row options={{ all: "All pages", one: `Only page ${page + 1}` }} value={scope} onChange={setScope} />}
              <Summary facts={trimmed(frame)} />
              {scope === "all" && pages > 1 && <Help>Every page loses the same share of each side.</Help>}
              <div>
                <Button
                  disabled={whole}
                  onClick={() => {
                    setFrame(WHOLE_PAGE);
                    run.announce("The frame covers the whole page again.");
                  }}
                >
                  Reset frame
                </Button>
              </div>
            </>
          )}
        </>
      }
      start={{
        label: "Crop PDF",
        hint: whole ? "Drag an edge or corner of the frame first." : undefined,
        note: (
          <Message kind="info" title="Cropping only hides content.">
            <p>What is outside the frame stays in the file, and others can bring it back.</p>
          </Message>
        ),
        begin,
      }}
    >
      {pdf && editing && (
        <CropStage previews={previews} pages={pages} page={page} onPage={setPage} frame={frame} onFrame={setFrame} announce={run.announce} />
      )}
    </ToolScreen>
  );
}
