"use client";

import { memo, useCallback, useRef, useState, type Dispatch, type KeyboardEvent, type MouseEvent, type SetStateAction } from "react";
import { plural } from "@/lib/files/format";
import { columnsOf, nextPosition } from "@/lib/pages/grid-keys";
import type { PreviewSession } from "@/lib/pages/preview-session";
import { Button } from "./Button";
import { Icon } from "./icons";
import { PagePicture } from "./PagePicture";
import styles from "./PageGrid.module.css";

/** The same numbers as --preview-width and --preview-height in app/tokens.css. */
export const PREVIEW = { width: 160, height: 226 };

/** Positions of the chosen pages, from 0. */
export type Selection = ReadonlySet<number>;

interface PageGridProps {
  previews: PreviewSession | undefined;
  pages: number;
  selected: Selection;
  onSelect: Dispatch<SetStateAction<Selection>>;
  /** Shown with every selected page, which is then dimmed, such as "Will be removed". */
  selectedLabel?: string;
  /** Turns to add to the pages, clockwise. */
  turns?: ReadonlyMap<number, number>;
}

/** All pages of a PDF, to choose some of them. */
export function PageGrid({ previews, pages, selected, onSelect, selectedLabel, turns }: PageGridProps) {
  const grid = useRef<HTMLDivElement>(null);
  /** The one page that Tab leads to. The arrow keys move on from there. */
  const [current, setCurrent] = useState(0);
  /** Where a choice with Shift begins. */
  const anchor = useRef(0);

  // Stays the same function, so a click draws only the pages that change.
  const choose = useCallback(
    (page: number, range: boolean) => {
      const [from, to] = [Math.min(anchor.current, page), Math.max(anchor.current, page)];
      if (!range) anchor.current = page;
      setCurrent(page);
      onSelect((before) => {
        const next = new Set(before);
        if (range) for (let index = from; index <= to; index++) next.add(index);
        else if (!next.delete(page)) next.add(page);
        return next;
      });
    },
    [onSelect],
  );

  const selectAll = () => onSelect(new Set(Array.from({ length: pages }, (_, index) => index)));

  const keyDown = (event: KeyboardEvent) => {
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      choose(current, event.shiftKey);
      return;
    }
    if (event.key.toLowerCase() === "a" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      selectAll();
      return;
    }
    const next = grid.current && nextPosition(event.key, current, pages, columnsOf(grid.current));
    if (next === undefined || next === null || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (event.shiftKey) choose(next, true);
    setCurrent(next);
    (grid.current?.children[next] as HTMLElement | undefined)?.focus();
  };

  return (
    <div className={styles.column}>
      <div className={styles.toolbar}>
        <Button onClick={selectAll} disabled={selected.size === pages}>
          Select all
        </Button>
        <Button onClick={() => onSelect(new Set())} disabled={selected.size === 0}>
          Clear selection
        </Button>
        <p className={styles.count} role="status">
          {selected.size.toLocaleString("en")} of {plural(pages, "page")} selected
        </p>
      </div>
      <div
        ref={grid}
        className={styles.grid}
        role="listbox"
        aria-label="Pages. Use the arrow keys to move and Space to select."
        aria-multiselectable="true"
        onKeyDown={keyDown}
      >
        {Array.from({ length: pages }, (_, page) => (
          <GridPage
            key={page}
            previews={previews}
            page={page}
            pages={pages}
            selected={selected.has(page)}
            label={selectedLabel}
            turn={turns?.get(page) ?? 0}
            reachable={page === current}
            onChoose={choose}
          />
        ))}
      </div>
    </div>
  );
}

interface GridPageProps {
  previews: PreviewSession | undefined;
  page: number;
  pages: number;
  selected: boolean;
  label?: string;
  turn: number;
  reachable: boolean;
  onChoose: (page: number, range: boolean) => void;
}

const turnWords: Record<number, string> = { 90: "turned right", 180: "turned upside down", 270: "turned left" };

const GridPage = memo(function GridPage({ previews, page, pages, selected, label, turn, reachable, onChoose }: GridPageProps) {
  // Starts with the words on screen, so people who speak to their computer can use them.
  const name = `Page ${page + 1}${selected && label ? ` ${label}` : ""}${turnWords[turn] ? `, ${turnWords[turn]}` : ""}`;
  return (
    <div
      role="option"
      aria-selected={selected}
      aria-label={name}
      aria-posinset={page + 1}
      aria-setsize={pages}
      tabIndex={reachable ? 0 : -1}
      className={styles.page}
      data-dimmed={selected && !!label}
      onClick={(event: MouseEvent) => onChoose(page, event.shiftKey)}
    >
      <PagePicture previews={previews} page={page} turn={turn} {...PREVIEW} />
      {selected && (
        <span className={styles.mark}>
          <Icon name={label ? "remove" : "check"} />
        </span>
      )}
      <span className={styles.label}>
        <strong>{page + 1}</strong> {selected && label}
      </span>
    </div>
  );
});
