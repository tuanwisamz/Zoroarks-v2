"use client";

import type { MouseEvent } from "react";
import { FileRows } from "@/components/FileRows";
import { Message } from "@/components/Message";
import { Summary } from "@/components/Summary";
import { ToolScreen } from "@/components/ToolScreen";
import { resultName } from "@/lib/download/names";
import { formatSize } from "@/lib/files/format";
import { LARGE_TOTAL_BYTES } from "@/lib/files/limits";
import { readyFiles, useFileList } from "@/lib/files/use-file-list";
import { task, useToolRun, type Note } from "@/lib/jobs/use-tool-run";
import styles from "./MergeTool.module.css";

const bookmarksNote: Note = {
  kind: "warning",
  title: "Bookmarks could not be kept.",
  text: "All pages are there, but the new file has no bookmarks.",
};

export function MergeTool() {
  const files = useFileList();
  const run = useToolRun(files);
  const ready = readyFiles(files.items);
  const pages = ready.reduce((total, { state }) => total + state.pages, 0);
  const totalSize = ready.reduce((total, { file }) => total + file.size, 0);

  const begin = (event: MouseEvent) => {
    const name = resultName(ready[0]?.file.name ?? "file.pdf", "merged");
    const inputs = ready.map(({ file, password }) => ({ file, password }));
    const merge = task({ id: "merge", name, fileIds: ready.map(({ id }) => id) }, { operation: "merge", inputs }, ({ file, pages, bookmarksLost }) => ({
      files: [{ name, file, pages, notes: bookmarksLost ? [bookmarksNote] : [] }],
    }));
    run.start(event, [merge], `Merging ${ready.length} PDFs.`);
  };

  return (
    <ToolScreen
      title="Merge PDFs"
      description="Join several PDFs into one file, in the order you choose."
      files={files}
      run={run}
      list={{ label: "Files, in the order they will be joined" }}
      afterRun={
        <FileRows
          label="Files in the new PDF"
          files={files}
          fixed
          statusOf={({ state }) => (state.status === "ready" ? null : <p className={styles.leftOut}>Left out</p>)}
          announce={run.announce}
        />
      }
      options={
        <>
          <h2>New PDF</h2>
          <Summary facts={{ Files: ready.length, Pages: pages }} />
          <p className={styles.hint}>Files are joined from top to bottom.</p>
          {run.step.name === "editing" && totalSize > LARGE_TOTAL_BYTES && (
            <Message kind="warning" title={`These files add up to ${formatSize(totalSize)}.`}>
              <p>Your browser may run out of memory. If it does, merge fewer files at a time.</p>
            </Message>
          )}
        </>
      }
      start={{
        label: ready.length < 2 ? "Merge PDFs" : `Merge ${ready.length} PDFs`,
        hint: ready.length < 2 ? "Add at least 2 PDFs to merge." : undefined,
        begin,
      }}
    />
  );
}
