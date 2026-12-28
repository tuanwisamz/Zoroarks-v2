"use client";

import { useState, type FormEvent, type MouseEvent } from "react";
import { Button } from "@/components/Button";
import { Help, Inline, TextField, wholeNumber } from "@/components/Fields";
import { ReorderGrid } from "@/components/ReorderGrid";
import { ToolScreen } from "@/components/ToolScreen";
import { resultName } from "@/lib/download/names";
import { task } from "@/lib/jobs/use-tool-run";
import { useFreshState } from "@/lib/pages/use-fresh-state";
import { useOnePdf } from "@/lib/pages/use-one-pdf";

/** Undefined means that no page has moved yet. */
type Order = number[] | undefined;

export function ReorderTool() {
  const { files, run, pdf, previews, editing, pages } = useOnePdf();
  const [moved, setMoved] = useFreshState<Order>(pdf?.id, undefined);
  const [page, setPage] = useState("");
  const [position, setPosition] = useState("");
  const order = moved ?? Array.from({ length: pages }, (_, index) => index);
  const changed = order.some((from, to) => from !== to);

  const move = (from: number, to: number) => {
    const next = [...order];
    next.splice(to, 0, ...next.splice(from, 1));
    setMoved(next);
  };

  const pageToMove = wholeNumber(page, 1, pages);
  const target = wholeNumber(position, 1, pages);
  const moveByNumber = (event: FormEvent) => {
    event.preventDefault();
    if (pageToMove === undefined || target === undefined) return;
    move(order.indexOf(pageToMove - 1), target - 1);
    run.announce(`Page ${pageToMove} moved to position ${target} of ${pages}.`);
    setPage("");
    setPosition("");
  };

  const begin = (event: MouseEvent) => {
    if (!pdf) return;
    const { id, file, password } = pdf;
    const name = resultName(file.name, "reordered");
    const job = task({ id, name, fileIds: [id] }, { operation: "pick", input: { file, password }, groups: [order] }, (result) => ({
      files: result.files.map((made) => ({ ...made, name })),
    }));
    run.start(event, [job], "Saving the new order.");
  };

  return (
    <ToolScreen
      title="Reorder pages"
      description="Drag pages into a new order, then save them as a new PDF."
      files={files}
      run={run}
      options={
        <>
          <h2>Order</h2>
          <Help>Drag a page to its new place. For a long PDF, it is quicker to type the numbers.</Help>
          {pdf && editing && (
            <>
              <form onSubmit={moveByNumber}>
                <Inline>
                  <TextField label="Page" value={page} onChange={setPage} numeric problem={page && pageToMove === undefined ? `1 to ${pages}` : undefined} />
                  <TextField
                    label="To position"
                    value={position}
                    onChange={setPosition}
                    numeric
                    problem={position && target === undefined ? `1 to ${pages}` : undefined}
                  />
                  <Button type="submit" disabled={pageToMove === undefined || target === undefined}>
                    Move
                  </Button>
                </Inline>
              </form>
              <div>
                <Button
                  disabled={!changed}
                  onClick={() => {
                    setMoved(undefined);
                    run.announce("The pages are back in their original order.");
                  }}
                >
                  Original order
                </Button>
              </div>
            </>
          )}
        </>
      }
      start={{ label: "Save new order", hint: changed ? undefined : "Move at least one page.", begin }}
    >
      {pdf && editing && <ReorderGrid previews={previews} order={order} onMove={move} announce={run.announce} />}
    </ToolScreen>
  );
}
