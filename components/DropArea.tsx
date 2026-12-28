"use client";

import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { Button } from "./Button";
import { Star } from "./Star";
import styles from "./DropArea.module.css";

interface DropAreaProps {
  /** What the tool takes, such as "PDF". */
  fileType: string;
  /** File endings and types for the file picker. */
  accept: string;
  /** With files, the area shrinks to a slim bar above them. */
  slim: boolean;
  /** For tools that open one PDF at a time: what the slim bar shows, in place of "Drop more files". */
  opened?: ReactNode;
  onFiles: (files: File[]) => void;
  children?: ReactNode;
}

const holdsFiles = (event: { dataTransfer: DataTransfer | null }) => event.dataTransfer?.types.includes("Files") ?? false;

/** Takes files by dropping or choosing: large and centered while empty, a slim bar once there are files. */
export function DropArea({ fileType, accept, slim, opened, onFiles, children }: DropAreaProps) {
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  // Moving between child elements fires "leave" and "enter" again, so count them.
  const depth = useRef(0);

  // A file that misses the area must not make the browser open it and leave the app.
  useEffect(() => {
    const ignore = (event: globalThis.DragEvent) => {
      if (holdsFiles(event)) event.preventDefault();
    };
    window.addEventListener("dragover", ignore);
    window.addEventListener("drop", ignore);
    return () => {
      window.removeEventListener("dragover", ignore);
      window.removeEventListener("drop", ignore);
    };
  }, []);

  const enter = (event: DragEvent) => {
    if (!holdsFiles(event)) return;
    depth.current++;
    setOver(true);
  };
  const leave = (event: DragEvent) => {
    if (!holdsFiles(event)) return;
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setOver(false);
  };
  const drop = (event: DragEvent) => {
    depth.current = 0;
    setOver(false);
    const files = [...event.dataTransfer.files];
    if (files.length > 0) onFiles(files);
  };

  return (
    <div className={styles.area} onDragEnter={enter} onDragLeave={leave} onDrop={drop}>
      <input
        ref={picker}
        type="file"
        multiple={!opened}
        accept={accept}
        hidden
        data-testid="file-picker"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          // Lets the same file be chosen again after it was removed.
          event.target.value = "";
          if (files.length > 0) onFiles(files);
        }}
      />
      <div className={slim ? styles.bar : styles.empty} data-over={over}>
        {/* The button keeps its place in this list, so it also keeps the keyboard focus when files arrive. */}
        {!slim ? <Star reaching={over} /> : (opened ?? <p>Drop more {fileType} files here</p>)}
        <Button
          look={slim ? "secondary" : "main"}
          size={slim ? "normal" : "large"}
          icon={slim && !opened ? "plus" : undefined}
          onClick={() => picker.current?.click()}
          data-add-files
        >
          {!slim ? `Choose ${fileType} files` : opened ? "Open another PDF" : "Add files"}
        </Button>
        {!slim && <p className={styles.or}>or drop them here</p>}
      </div>
      {children}
    </div>
  );
}
