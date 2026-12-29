"use client";

import { useEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { formatSize, plural } from "@/lib/files/format";
import { fileKinds, type FileKind } from "@/lib/files/kinds";
import { readyFiles, type FileList } from "@/lib/files/use-file-list";
import type { ToolRun } from "@/lib/jobs/use-tool-run";
import { problems } from "@/lib/messages";
import { Button } from "./Button";
import { DropArea } from "./DropArea";
import { FileName } from "./FileName";
import { FileMessage, FileRows } from "./FileRows";
import { Message } from "./Message";
import { RunPanel } from "./RunPanel";
import { ToolLayout } from "./ToolLayout";
import styles from "./ToolScreen.module.css";

interface ToolScreenProps {
  title: string;
  description: string;
  /** What the tool takes and makes. PDFs, unless it says otherwise. */
  kind?: FileKind;
  /** What comes out, such as "Word document". Leave it out when it is the same as what goes in. */
  makes?: string;
  files: FileList;
  run: ToolRun;
  /** The list of files. Leave it out for a tool that opens one PDF at a time. */
  list?: { label: string; sortable?: boolean };
  /** Shown below the files while the user makes choices, such as the pages of a PDF. */
  children?: ReactNode;
  /** Shown below the progress and the results. */
  afterRun?: ReactNode;
  options: ReactNode;
  start: {
    label: string;
    /** Why the job cannot start yet, or undefined when it can. */
    hint?: ReactNode;
    /** Always visible above the button. */
    note?: ReactNode;
    begin: (event: MouseEvent) => void;
  };
  zipName?: string;
}

/** Everything the tools have in common: adding files, the options panel, progress, results and focus. */
export function ToolScreen({ title, description, kind = fileKinds.pdf, makes = kind.noun, files, run, list, children, afterRun, options, start, zipName = "pdfs.zip" }: ToolScreenProps) {
  const { items } = files;
  const { step } = run;
  const editing = step.name === "editing";
  const checking = items.some(({ state }) => state.status === "checking" || (state.status === "locked" && state.checking));
  const ready = readyFiles(items).length;
  const leftOut = checking ? 0 : items.length - ready;
  const blocked = checking || ready === 0 || start.hint !== undefined;

  // The button that was pressed is replaced, so the focus moves to its successor.
  const lastStep = useRef(step.name);
  useEffect(() => {
    if (lastStep.current === step.name) return;
    lastStep.current = step.name;
    const next = document.querySelector<HTMLElement>("[data-next]:not(:disabled)") ?? document.querySelector<HTMLElement>("[data-add-files]");
    next?.focus();
  }, [step.name]);

  const [only] = items;
  const opened = !list && only && (
    <div className={styles.opened}>
      <FileName name={only.file.name} />
      <p className={styles.facts}>
        {only.state.status === "checking" ? "Checking" : only.state.status === "ready" ? plural(only.state.pages, "page") : "Not open yet"},{" "}
        {formatSize(only.file.size)}
      </p>
    </div>
  );
  const needsAttention = !list && only && only.state.status !== "checking" && (only.state.status !== "ready" || only.state.repaired);

  const outputs = step.name === "done" ? step.tasks.reduce((total, { state }) => total + (state.status === "done" ? state.outputs.length : 0), 0) : 0;

  return (
    <>
      <ToolLayout
        title={title}
        description={description}
        empty={editing && items.length === 0}
        files={
          editing ? (
            <DropArea kind={kind} slim={items.length > 0} opened={opened || undefined} onFiles={files.add}>
              {step.problem && items.length > 0 && (
                <div className={styles.box}>
                  <Message kind="error" title={problems[step.problem].cause}>
                    <p>{problems[step.problem].next}</p>
                    <div>
                      <Button onClick={start.begin} disabled={blocked}>
                        Try again
                      </Button>
                    </div>
                  </Message>
                </div>
              )}
              {files.notAdded > 0 && (
                <Message kind="info" title="This tool opens one PDF at a time.">
                  <p>{files.notAdded === 1 ? "The other file was not opened." : `The other ${files.notAdded} files were not opened.`}</p>
                </Message>
              )}
              {needsAttention && (
                <div className={styles.message}>
                  <FileMessage item={only} files={files} onRemove={files.clear} />
                </div>
              )}
              {list && items.length > 0 && <FileRows label={list.label} files={files} sortable={list.sortable} announce={run.announce} />}
              {children}
            </DropArea>
          ) : (
            <div className={styles.column}>
              <RunPanel run={run} noun={makes} />
              {afterRun}
            </div>
          )
        }
        options={
          <>
            {options}
            {editing && list && leftOut > 0 && ready > 0 && (
              <Message kind="warning" title={`${plural(leftOut, "file")} will be left out.`}>
                <p>Look for the {leftOut === 1 ? "message" : "messages"} in the list.</p>
              </Message>
            )}
          </>
        }
        actions={
          <>
            {start.note}
            {editing ? (
              <>
                {!checking && ready > 0 && start.hint && <p className={styles.hint}>{start.hint}</p>}
                <Button look="main" onClick={start.begin} disabled={blocked} data-next>
                  {checking ? (items.length === 1 ? "Checking the file" : "Checking files") : start.label}
                </Button>
              </>
            ) : step.name === "working" ? (
              <Button onClick={run.cancel} data-next>
                Cancel
              </Button>
            ) : (
              <>
                {run.packingProblem && (
                  <Message kind="error" title={problems[run.packingProblem].cause}>
                    <p>Download the files one by one instead.</p>
                  </Message>
                )}
                {outputs > 1 && (
                  <Button look="main" icon="download" onClick={() => run.downloadAll(zipName)} aria-disabled={run.packing !== undefined} data-next>
                    {run.packing === undefined ? "Download all as ZIP" : `Packing the ZIP, ${run.packing}%`}
                  </Button>
                )}
                <Button onClick={run.startAgain}>Start again</Button>
              </>
            )}
          </>
        }
      />
      <p className="visually-hidden" role="status">
        {run.announcement}
      </p>
    </>
  );
}
