"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/Button";
import { DropArea } from "@/components/DropArea";
import { FileName } from "@/components/FileName";
import { plural } from "@/lib/files/format";
import { fileKinds } from "@/lib/files/kinds";
import { setWaitingFiles, waitingFiles } from "@/lib/files/waiting-files";
import styles from "./HomeDrop.module.css";

const NAMES_SHOWN = 3;

/** Takes files before a tool is chosen. The tool that opens next picks them up. */
export function HomeDrop() {
  const [files, setFiles] = useState(waitingFiles);
  const change = (next: File[]) => {
    setWaitingFiles(next);
    setFiles(next);
  };
  const area = useRef<HTMLDivElement>(null);
  const removeAll = () => {
    change([]);
    // This button disappears, so the focus moves to the one that adds files.
    area.current?.querySelector<HTMLElement>("[data-add-files]")?.focus();
  };
  const more = files.length - NAMES_SHOWN;

  return (
    <div ref={area} className={styles.home}>
      <DropArea kind={fileKinds.any} slim={files.length > 0} onFiles={(added) => change([...files, ...added])}>
        {files.length > 0 && (
          <div className={styles.waiting}>
            <div className={styles.words}>
              <h2>Now choose a tool below</h2>
              <ul aria-label="Files you added">
                {files.slice(0, NAMES_SHOWN).map((file, index) => (
                  <li key={index}>
                    <FileName name={file.name} />
                  </li>
                ))}
              </ul>
              {more > 0 && <p className={styles.more}>and {plural(more, "more file")}</p>}
            </div>
            <Button onClick={removeAll}>{files.length === 1 ? "Remove" : "Remove all"}</Button>
          </div>
        )}
      </DropArea>
      <p className="visually-hidden" role="status">
        {files.length > 0 && `${plural(files.length, "file")} added. Now choose a tool below.`}
      </p>
    </div>
  );
}
