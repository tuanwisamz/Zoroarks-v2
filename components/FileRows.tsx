"use client";

import {
  closestCenter,
  DndContext,
  KeyboardCode,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type Modifier,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { formatSize, plural } from "@/lib/files/format";
import type { FileItem, FileList } from "@/lib/files/use-file-list";
import { problems, worthRetrying } from "@/lib/messages";
import { Button, IconButton } from "./Button";
import { FileName } from "./FileName";
import { Icon } from "./icons";
import { Message } from "./Message";
import { PasswordForm } from "./PasswordForm";
import styles from "./FileRows.module.css";

interface FileRowsProps {
  label: string;
  files: FileList;
  /** False when the order of the files makes no difference. */
  sortable?: boolean;
  /** While a job runs and afterwards, files keep their place but cannot be changed. */
  fixed?: boolean;
  /** Replaces the messages of a row once the list is fixed. */
  statusOf?: (item: FileItem) => ReactNode;
  announce: (message: string) => void;
}

const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 });

const motionQuery = "(prefers-reduced-motion: reduce)";
function useReducedMotion() {
  return useSyncExternalStore(
    (listener) => {
      const query = window.matchMedia(motionQuery);
      query.addEventListener("change", listener);
      return () => query.removeEventListener("change", listener);
    },
    () => window.matchMedia(motionQuery).matches,
    () => false,
  );
}

export function FileRows({ label, files, sortable = true, fixed = false, statusOf, announce }: FileRowsProps) {
  const { items } = files;
  const list = useRef<HTMLOListElement>(null);
  const focusAfterRemove = useRef<string | null | undefined>(undefined);

  // The button that was pressed is gone, so move the focus somewhere useful.
  useEffect(() => {
    const target = focusAfterRemove.current;
    if (target === undefined) return;
    focusAfterRemove.current = undefined;
    const button = target
      ? list.current?.querySelector<HTMLElement>(`[data-remove="${target}"]`)
      : document.querySelector<HTMLElement>("[data-add-files]");
    button?.focus();
  }, [items]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: [KeyboardCode.Space], end: [KeyboardCode.Space], cancel: [KeyboardCode.Esc] },
    }),
  );

  // Picking a file up also reports that it is over its own place. Saying so
  // would cut off "Picked up" for screen reader users.
  const justPickedUp = useRef(false);
  const announcements = useMemo<Announcements>(() => {
    const name = (id: string | number) => items.find((item) => item.id === id)?.file.name ?? "File";
    const place = (id: string | number) => `position ${items.findIndex((item) => item.id === id) + 1} of ${items.length}`;
    return {
      onDragStart: ({ active }) => {
        justPickedUp.current = true;
        return `Picked up ${name(active.id)}, ${place(active.id)}.`;
      },
      onDragOver: ({ active, over }) => {
        const first = justPickedUp.current;
        justPickedUp.current = false;
        if (!over || (first && over.id === active.id)) return undefined;
        return `${name(active.id)} is over ${place(over.id)}.`;
      },
      onDragEnd: ({ active, over }) => `${name(active.id)} dropped${over ? ` at ${place(over.id)}` : ""}.`,
      onDragCancel: ({ active }) => `Move cancelled. ${name(active.id)} is back at ${place(active.id)}.`,
    };
  }, [items]);

  const dragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    files.move(
      String(active.id),
      items.findIndex((item) => item.id === over.id),
    );
  };

  const moveTo = (item: FileItem, to: number) => {
    if (to < 0 || to >= items.length) return;
    files.move(item.id, to);
    announce(`${item.file.name} moved to position ${to + 1} of ${items.length}.`);
  };

  const remove = (item: FileItem, index: number) => {
    focusAfterRemove.current = (items[index + 1] ?? items[index - 1])?.id ?? null;
    files.remove(item.id);
    announce(`${item.file.name} removed.`);
  };

  return (
    <DndContext
      id="file-rows"
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[verticalOnly]}
      onDragEnd={dragEnd}
      accessibility={{
        announcements,
        screenReaderInstructions: {
          draggable: "Press Space to pick up this file. Move it with the arrow keys. Press Space to drop it, or Escape to cancel.",
        },
      }}
    >
      <SortableContext items={items} strategy={verticalListSortingStrategy} disabled={fixed || !sortable}>
        <ol className={styles.list} aria-label={label} ref={list}>
          {items.map((item, index) => (
            <FileRow key={item.id} item={item} fixed={fixed} sortable={sortable}>
              {!fixed && (
                <div className={styles.buttons}>
                  {sortable && (
                    <>
                      <IconButton
                        icon="up"
                        label={`Move up ${item.file.name}`}
                        aria-disabled={index === 0}
                        onClick={() => moveTo(item, index - 1)}
                      />
                      <IconButton
                        icon="down"
                        label={`Move down ${item.file.name}`}
                        aria-disabled={index === items.length - 1}
                        onClick={() => moveTo(item, index + 1)}
                      />
                    </>
                  )}
                  <IconButton icon="remove" label={`Remove ${item.file.name}`} data-remove={item.id} onClick={() => remove(item, index)} />
                </div>
              )}
              {fixed ? statusOf?.(item) : <FileMessage item={item} files={files} onRemove={() => remove(item, index)} />}
            </FileRow>
          ))}
        </ol>
      </SortableContext>
    </DndContext>
  );
}

function FileRow({ item, fixed, sortable, children }: { item: FileItem; fixed: boolean; sortable: boolean; children: ReactNode }) {
  const reducedMotion = useReducedMotion();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    transition: reducedMotion ? null : { duration: 150, easing: "ease" },
  });
  const { state, file } = item;
  return (
    <li
      ref={setNodeRef}
      className={styles.row}
      data-dragging={isDragging}
      data-fixed={fixed}
      data-sortable={sortable}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      {!fixed && sortable && (
        <button
          type="button"
          ref={setActivatorNodeRef}
          className={styles.handle}
          title="Drag to change the order"
          {...attributes}
          {...listeners}
          aria-label={`Move ${file.name}`}
        >
          <Icon name="handle" />
        </button>
      )}
      <FileName name={file.name} />
      <span className={styles.fact}>
        {state.status === "ready" && (state.label ?? plural(state.pages, "page"))}
        {state.status === "checking" && "Checking"}
      </span>
      <span className={styles.fact}>{formatSize(file.size)}</span>
      {children}
    </li>
  );
}

/** What the user must know or decide about one file, such as its password. */
export function FileMessage({ item, files, onRemove }: { item: FileItem; files: FileList; onRemove: () => void }) {
  const { state, file } = item;
  let message: ReactNode = null;
  if (state.status === "locked") {
    message = (
      <PasswordForm fileName={file.name} wrong={state.wrong} checking={state.checking} onUnlock={(password) => files.check(item, password)} />
    );
  } else if (state.status === "large") {
    message = (
      <Message kind="warning" title={`This file is ${formatSize(file.size)}, which may be too large for the browser.`}>
        <div className={styles.choices}>
          <Button onClick={() => files.check(item)}>Continue</Button>
          <Button onClick={onRemove}>Cancel</Button>
        </div>
      </Message>
    );
  } else if (state.status === "scan") {
    message = (
      <Message kind="warning" title="This PDF is a scan. It holds pictures of pages, but no real text.">
        <p>The new file will hold those pictures. You will not be able to edit the words.</p>
        <div className={styles.choices}>
          <Button onClick={() => files.acceptScan(item)}>Continue</Button>
          <Button onClick={onRemove}>Cancel</Button>
        </div>
      </Message>
    );
  } else if (state.status === "failed") {
    const { cause, next } = problems[state.code];
    message = (
      <Message kind="error" title={cause}>
        <p>{next}</p>
        {worthRetrying.has(state.code) && (
          <div className={styles.choices}>
            <Button onClick={() => files.check(item)}>Try again</Button>
          </div>
        )}
      </Message>
    );
  } else if (state.status === "ready" && (state.repaired || state.someScans)) {
    message = (
      <>
        {state.repaired && (
          <Message kind="warning" title={`This PDF is damaged, but ${plural(state.pages, "page")} could be recovered.`}>
            <p>Check these pages in the finished file.</p>
          </Message>
        )}
        {state.someScans && (
          <Message kind="warning" title="Some pages of this PDF are scans, without real text.">
            <p>The words on those pages cannot be edited or copied in the new file.</p>
          </Message>
        )}
      </>
    );
  }
  return message && <div className={styles.message}>{message}</div>;
}
