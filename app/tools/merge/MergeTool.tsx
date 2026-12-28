"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Button } from "@/components/Button";
import { DropArea } from "@/components/DropArea";
import { FileName } from "@/components/FileName";
import { FileRows } from "@/components/FileRows";
import { Message } from "@/components/Message";
import { ProgressLine } from "@/components/ProgressLine";
import { ToolLayout } from "@/components/ToolLayout";
import { toJobError, type ProblemCode } from "@/engines/errors";
import { resultName } from "@/lib/download/names";
import { downloadFile, type NamedFile } from "@/lib/download/save";
import { formatSize, plural } from "@/lib/files/format";
import { LARGE_TOTAL_BYTES } from "@/lib/files/limits";
import { useFileList, type FileItem } from "@/lib/files/use-file-list";
import { pdfQueue } from "@/lib/jobs/pdf-queue";
import type { JobProgress, JobStage } from "@/lib/jobs/protocol";
import { problems } from "@/lib/messages";
import { useUnloadWarning } from "@/lib/use-unload-warning";
import styles from "./MergeTool.module.css";

type Step =
  | { name: "editing"; problem?: ProblemCode }
  | { name: "working"; progress: JobProgress }
  | { name: "done"; result: { name: string; size: number; pages: number; bookmarksLost: boolean } };

const stageWords: Record<JobStage, string> = {
  waiting: "Waiting",
  loading: "Loading the PDF tools",
  working: "Reading files",
  joining: "Joining files",
  restoring: "Restoring bookmarks and links",
  checking: "Checking the new file",
};

const isReady = (item: FileItem) => item.state.status === "ready";
/** A second click of a double-click must not cancel the job it just started. */
const DOUBLE_CLICK_MS = 500;

export function MergeTool() {
  const files = useFileList();
  const { items } = files;
  const [step, setStep] = useState<Step>({ name: "editing" });
  const [announcement, setAnnouncement] = useState("");
  const cancelJob = useRef<(() => void) | undefined>(undefined);
  // Not in the state: React keeps the previous state for a while, and with it up to gigabytes of memory.
  const output = useRef<NamedFile | undefined>(undefined);
  const startedAt = useRef(0);
  const startedAgain = useRef(false);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const downloadButton = useRef<HTMLButtonElement>(null);

  useUnloadWarning(step.name === "working");
  useEffect(() => () => cancelJob.current?.(), []);

  // The button that was pressed is replaced, so the focus moves to its successor.
  useEffect(() => {
    if (step.name === "working") cancelButton.current?.focus();
    if (step.name === "done") downloadButton.current?.focus();
    if (step.name === "editing" && startedAgain.current) document.querySelector<HTMLElement>("[data-add-files]")?.focus();
    startedAgain.current = false;
  }, [step.name]);

  const ready = items.filter(isReady);
  const checking = items.some(({ state }) => state.status === "checking" || (state.status === "locked" && state.checking));
  const leftOut = checking ? 0 : items.length - ready.length;
  const pages = ready.reduce((total, { state }) => total + (state.status === "ready" ? state.pages : 0), 0);
  const totalSize = ready.reduce((total, { file }) => total + file.size, 0);
  const outputName = resultName(ready[0]?.file.name ?? "file.pdf", "merged");

  const start = (event: MouseEvent) => {
    const chosen = ready;
    startedAt.current = event.timeStamp;
    setStep({ name: "working", progress: { stage: "waiting", percent: 0 } });
    setAnnouncement(`Merging ${chosen.length} PDFs.`);
    const job = pdfQueue.run(
      { operation: "merge", inputs: chosen.map(({ file, password }) => ({ file, password })) },
      (progress) => setStep((current) => (current.name === "working" ? { name: "working", progress } : current)),
    );
    cancelJob.current = job.cancel;
    job.result
      // A finished job still holds its result, so let go of it.
      .finally(() => (cancelJob.current = undefined))
      .then(({ file, pages, bookmarksLost }) => {
        output.current = { name: outputName, file };
        setStep({ name: "done", result: { name: outputName, size: file.size, pages, bookmarksLost } });
        setAnnouncement(`${outputName} is ready to download.`);
        files.forgetPasswords();
      })
      .catch((error: unknown) => {
        const { code, item } = toJobError(error);
        const culprit = item === undefined ? undefined : chosen[item];
        if (culprit) files.fail(culprit.id, code);
        setStep({ name: "editing", problem: culprit || code === "cancelled" ? undefined : code });
        setAnnouncement(`${culprit ? `${culprit.file.name}: ` : ""}${problems[code].cause}`);
      });
  };

  const startAgain = () => {
    output.current = undefined;
    startedAgain.current = true;
    files.clear();
    setStep({ name: "editing" });
    setAnnouncement("");
  };

  const editing = step.name === "editing";

  return (
    <>
      <ToolLayout
        title="Merge PDFs"
        description="Join several PDFs into one file, in the order you choose."
        empty={editing && items.length === 0}
        files={
          editing ? (
            <DropArea fileType="PDF" accept=".pdf,application/pdf" slim={items.length > 0} onFiles={files.add}>
              {step.problem && items.length > 0 && (
                <div className={styles.output}>
                  <Message kind="error" title={problems[step.problem].cause}>
                    <p>{problems[step.problem].next}</p>
                    <div>
                      <Button onClick={start} disabled={ready.length < 2 || checking}>
                        Try again
                      </Button>
                    </div>
                  </Message>
                </div>
              )}
              {items.length > 0 && (
                <FileRows label="Files, in the order they will be joined" files={files} fixed={false} announce={setAnnouncement} />
              )}
            </DropArea>
          ) : (
            <div className={styles.column}>
              <div className={styles.output}>
                {step.name === "working" ? (
                  <>
                    <FileName name={outputName} />
                    <ProgressLine label={stageWords[step.progress.stage]} percent={step.progress.percent} />
                  </>
                ) : (
                  <>
                    <div className={styles.result}>
                      <Message kind="success" title="Your PDF is ready">
                        <FileName name={step.result.name} />
                        <p className={styles.facts}>
                          {plural(step.result.pages, "page")}, {formatSize(step.result.size)}
                        </p>
                      </Message>
                      <Button ref={downloadButton} look="main" icon="download" onClick={() => output.current && downloadFile(output.current)}>
                        Download
                      </Button>
                    </div>
                    {step.result.bookmarksLost && (
                      <Message kind="warning" title="Bookmarks could not be kept.">
                        <p>All pages are there, but the new file has no bookmarks.</p>
                      </Message>
                    )}
                  </>
                )}
              </div>
              <FileRows
                label="Files in the new PDF"
                files={files}
                fixed
                statusOf={(item) => (isReady(item) ? null : <p className={styles.leftOut}>Left out</p>)}
                announce={setAnnouncement}
              />
            </div>
          )
        }
        options={
          <>
            <h2>New PDF</h2>
            <dl className={styles.summary}>
              <div>
                <dt>Files</dt>
                <dd>{ready.length}</dd>
              </div>
              <div>
                <dt>Pages</dt>
                <dd>{pages.toLocaleString("en")}</dd>
              </div>
            </dl>
            <p className={styles.hint}>Files are joined from top to bottom.</p>
            {editing && leftOut > 0 && ready.length > 0 && (
              <Message kind="warning" title={`${plural(leftOut, "file")} will be left out.`}>
                <p>Look for the {leftOut === 1 ? "message" : "messages"} in the list.</p>
              </Message>
            )}
            {editing && totalSize > LARGE_TOTAL_BYTES && (
              <Message kind="warning" title={`These files add up to ${formatSize(totalSize)}.`}>
                <p>Your browser may run out of memory. If it does, merge fewer files at a time.</p>
              </Message>
            )}
          </>
        }
        actions={
          step.name === "editing" ? (
            <>
              {ready.length < 2 && !checking && <p className={styles.hint}>Add at least 2 PDFs to merge.</p>}
              <Button look="main" onClick={start} disabled={ready.length < 2 || checking}>
                {checking ? "Checking files" : ready.length < 2 ? "Merge PDFs" : `Merge ${ready.length} PDFs`}
              </Button>
            </>
          ) : step.name === "working" ? (
            <Button
              ref={cancelButton}
              onClick={(event) => {
                if (event.timeStamp - startedAt.current > DOUBLE_CLICK_MS) cancelJob.current?.();
              }}
            >
              Cancel
            </Button>
          ) : (
            <Button onClick={startAgain}>Start again</Button>
          )
        }
      />
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
    </>
  );
}
