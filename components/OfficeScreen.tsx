"use client";

import type { MouseEvent, ReactNode } from "react";
import type { OfficeApp } from "@/engines/office/open";
import type { SheetMode } from "@/engines/office/to-pdf";
import { resultName } from "@/lib/download/names";
import { listOf, pageList, plural } from "@/lib/files/format";
import { fileKinds } from "@/lib/files/kinds";
import { readyFiles, useFileList } from "@/lib/files/use-file-list";
import { useOwnFonts, type OwnFonts } from "@/lib/fonts/use-own-fonts";
import type { Operations } from "@/lib/jobs/protocol";
import { task, useToolRun, type Note } from "@/lib/jobs/use-tool-run";
import { CheckField, Help } from "./Fields";
import { Message } from "./Message";
import { ToolScreen } from "./ToolScreen";

function notesFor({ replaced, emptyBoxes, hiddenSlides }: Operations["office-to-pdf"]["result"], fonts: OwnFonts): Note[] {
  const notes: Note[] = [];
  const hint = fonts.supported && fonts.state !== "on" ? " To avoid this, start again and use the fonts from this computer." : "";
  if (emptyBoxes.length > 0) {
    notes.push({
      kind: "warning",
      title: `${pageList(emptyBoxes)} ${emptyBoxes.length === 1 ? "has" : "have"} letters that could not be drawn.`,
      text: `No font here has them, so the PDF shows empty boxes.${hint}`,
    });
  }
  if (replaced.length > 0) {
    notes.push({
      kind: "info",
      title: replaced.length === 1 ? "A font was replaced." : `${replaced.length} fonts were replaced.`,
      text: `${listOf(replaced.map(({ wanted, used }) => `${wanted} became ${used}`))}. Lines may break in other places.${hint}`,
    });
  }
  if (hiddenSlides > 0) notes.push({ kind: "info", title: `${plural(hiddenSlides, "hidden slide")} ${hiddenSlides === 1 ? "was" : "were"} left out.` });
  return notes;
}

function FontChoice({ fonts }: { fonts: OwnFonts }) {
  if (!fonts.supported) return <Help>Fonts that are not free are replaced by similar ones. In Chrome and Edge, this tool can use the fonts of your computer instead.</Help>;
  return (
    <>
      <CheckField
        label="Use fonts from this computer"
        checked={fonts.state === "on" || fonts.state === "asking"}
        onChange={(wanted) => void fonts.set(wanted)}
        help="Without them, fonts that are not free are replaced by similar ones."
      />
      {fonts.state === "refused" && (
        <Message kind="warning" title="The browser did not share your fonts.">
          <p>Click the icon next to the address, allow fonts, then try again.</p>
        </Message>
      )}
    </>
  );
}

interface OfficeScreenProps {
  app: OfficeApp;
  title: string;
  description: string;
  /** More choices, shown above the one about fonts. */
  choices?: ReactNode;
  help: ReactNode;
  sheets?: SheetMode;
}

/** The three tools that turn Office files into PDFs differ only in their words and in a choice about sheets. */
export function OfficeScreen({ app, title, description, choices, help, sheets = "fit" }: OfficeScreenProps) {
  const files = useFileList({ kind: app });
  const run = useToolRun(files);
  const fonts = useOwnFonts();
  const ready = readyFiles(files.items);
  const kind = fileKinds[app];

  const begin = (event: MouseEvent) => {
    const jobs = ready.map(({ id, file, password, state }) => {
      const name = resultName(file.name);
      return task(
        { id, name, fileIds: [id] },
        { operation: "office-to-pdf", input: { file, password }, app, choices: { sheets, language: navigator.language }, fonts: [] },
        (result) => ({ files: [{ name, file: result.file, pages: result.pages, notes: notesFor(result, fonts) }] }),
        async (job) => ({ ...job, fonts: await fonts.filesFor(state.office?.fonts ?? [], state.office?.scripts ?? []) }),
      );
    });
    run.start(event, jobs, `Turning ${plural(jobs.length, kind.noun)} into PDF.`);
  };

  return (
    <ToolScreen
      title={title}
      description={description}
      kind={kind}
      makes="PDF"
      files={files}
      run={run}
      list={{ label: "Files to turn into PDF", sortable: false }}
      options={
        <>
          <h2>PDF</h2>
          {run.step.name === "editing" && (
            <>
              {choices}
              <FontChoice fonts={fonts} />
            </>
          )}
          {help}
        </>
      }
      start={{
        label: ready.length > 1 ? `Convert ${plural(ready.length, kind.noun)}` : "Convert to PDF",
        hint: fonts.state === "asking" ? "Waiting for your fonts" : undefined,
        begin,
      }}
    />
  );
}
