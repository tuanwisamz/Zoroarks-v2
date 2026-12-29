"use client";

import { useState, type MouseEvent } from "react";
import { CheckField, Choice, Help } from "@/components/Fields";
import { ToolScreen } from "@/components/ToolScreen";
import type { PhotoChoices } from "@/engines/photos/convert";
import { photoName } from "@/lib/download/names";
import { plural } from "@/lib/files/format";
import { fileKinds } from "@/lib/files/kinds";
import { readyFiles, useFileList } from "@/lib/files/use-file-list";
import { task, useToolRun, type Note } from "@/lib/jobs/use-tool-run";

const formats: Record<PhotoChoices["format"], string> = { jpg: "JPG", png: "PNG" };
const formatHelp: Record<PhotoChoices["format"], string> = {
  jpg: "Small files that open everywhere. See-through parts become white.",
  png: "Keeps every detail and see-through parts, but files are much larger.",
};

const cutNote: Note = {
  kind: "warning",
  title: "The end of this photo is missing.",
  text: "The original file is incomplete, so a part of the new photo may be blank. Look for another copy.",
};

export function ConverterTool() {
  const files = useFileList({ kind: "photo" });
  const run = useToolRun(files);
  const ready = readyFiles(files.items);
  const [format, setFormat] = useState<PhotoChoices["format"]>("jpg");
  const [removeHidden, setRemoveHidden] = useState(false);
  const labels = new Set(ready.map(({ state }) => state.label));

  const begin = (event: MouseEvent) => {
    const jobs = ready.map(({ id, file }) => {
      const name = photoName(file.name, format);
      return task({ id, name, fileIds: [id] }, { operation: "photo", file, choices: { format, keepHidden: !removeHidden } }, (made) => ({
        files: [{ name, file: made.file, measure: `${made.width} × ${made.height} pixels`, notes: made.cut ? [cutNote] : [] }],
      }));
    });
    run.start(event, jobs, `Converting ${plural(jobs.length, "photo")}.`);
  };

  return (
    <ToolScreen
      title="Convert photos"
      description="Turn HEIC, CR3, other RAW files, JPG and PNG into JPG or PNG."
      kind={fileKinds.photo}
      files={files}
      run={run}
      list={{ label: "Files to convert", sortable: false }}
      zipName="photos.zip"
      options={
        <>
          <h2>New photos</h2>
          {run.step.name === "editing" && (
            <>
              <Choice label="File type" row options={formats} value={format} onChange={setFormat} />
              <Help>{formatHelp[format]}</Help>
              <CheckField
                label="Remove hidden photo data"
                checked={removeHidden}
                onChange={setRemoveHidden}
                help="The date, camera and place where the photo was taken. Remove it before you share photos with strangers."
              />
              {labels.has("HEIC") && <Help>Live Photos become still photos, and very bright areas can look a little flatter than on the phone.</Help>}
            </>
          )}
        </>
      }
      start={{ label: ready.length > 1 ? `Convert ${ready.length} photos` : "Convert photo", begin }}
    />
  );
}
