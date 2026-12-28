"use client";

import { memo, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { columnsOf, nextPosition } from "@/lib/pages/grid-keys";
import type { PreviewSession } from "@/lib/pages/preview-session";
import { Icon } from "./icons";
import { PREVIEW } from "./PageGrid";
import { PagePicture } from "./PagePicture";
import styles from "./PageGrid.module.css";

interface ReorderGridProps {
  previews: PreviewSession | undefined;
  /** Positions in the original file, from 0, in their new order. */
  order: number[];
  onMove: (from: number, to: number) => void;
  announce: (message: string) => void;
}

/** A click may shake a little. Only a longer way counts as dragging. */
const DRAG_DISTANCE = 4;
const SCROLL_ZONE = 90;
const SCROLL_SPEED = 14;

const inside = "[data-position]";
const positionOf = (element: Element | null | undefined) => Number((element as HTMLElement | null | undefined)?.dataset.position ?? -1);

/**
 * All pages of a PDF, to drag them into a new order. dnd-kit, which sorts the
 * file list, becomes slow with hundreds of pages, so the pages are moved here.
 */
export function ReorderGrid({ previews, order, onMove, announce }: ReorderGridProps) {
  const grid = useRef<HTMLOListElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  /** A page picked up with the keyboard, and where it would land. */
  const [picked, setPicked] = useState<{ from: number; to: number }>();
  const focusNext = useRef<number | undefined>(undefined);
  const stopDragging = useRef<(() => void) | undefined>(undefined);
  const count = order.length;

  const pageAt = (position: number) => grid.current?.children[position] as HTMLElement | undefined;

  /** Draws the line in the gap where the page would land. */
  const showLine = (from: number, to: number | undefined) => {
    if (!line.current) return;
    const target = to === undefined || to === from ? undefined : pageAt(to);
    line.current.hidden = !target;
    if (!target || to === undefined) return;
    const gap = 8;
    const left = to > from ? target.offsetLeft + target.offsetWidth + gap / 2 : target.offsetLeft - gap / 2;
    Object.assign(line.current.style, { left: `${left - 2}px`, top: `${target.offsetTop}px`, height: `${target.offsetHeight}px` });
  };

  // The page that moved keeps the focus at its new place.
  useEffect(() => {
    if (focusNext.current === undefined) return;
    pageAt(focusNext.current)?.querySelector<HTMLElement>("button")?.focus();
    focusNext.current = undefined;
  }, [order]);
  useEffect(() => () => stopDragging.current?.(), []);

  const drop = (from: number, to: number) => {
    const page = (order[from] ?? 0) + 1;
    if (from === to) return announce(`Page ${page} stays at position ${from + 1}.`);
    focusNext.current = to;
    setCurrent(to);
    onMove(from, to);
    announce(`Page ${page} dropped at position ${to + 1} of ${count}.`);
  };

  const keyDown = (event: KeyboardEvent) => {
    const position = positionOf((event.target as Element).closest(inside));
    if (position < 0 || !grid.current) return;
    const page = (order[picked?.from ?? position] ?? 0) + 1;
    if (event.key === " ") {
      event.preventDefault();
      if (picked) {
        setPicked(undefined);
        showLine(0, undefined);
        drop(picked.from, picked.to);
      } else {
        setPicked({ from: position, to: position });
        announce(`Picked up page ${page}, position ${position + 1} of ${count}. Move it with the arrow keys.`);
      }
      return;
    }
    if (event.key === "Escape" && picked) {
      event.preventDefault();
      setPicked(undefined);
      showLine(0, undefined);
      announce(`Move cancelled. Page ${page} is back at position ${picked.from + 1}.`);
      return;
    }
    const next = nextPosition(event.key, picked?.to ?? position, count, columnsOf(grid.current));
    if (next === undefined) return;
    event.preventDefault();
    if (picked) {
      setPicked({ from: picked.from, to: next });
      showLine(picked.from, next);
      pageAt(next)?.scrollIntoView({ block: "nearest" });
      announce(`Page ${page} would land at position ${next + 1} of ${count}.`);
    } else {
      setCurrent(next);
      pageAt(next)?.querySelector<HTMLElement>("button")?.focus();
    }
  };

  const letGo = () => {
    if (!picked) return;
    setPicked(undefined);
    showLine(0, undefined);
  };

  const pointerDown = (event: PointerEvent) => {
    const tile = (event.target as Element).closest<HTMLElement>(inside);
    const list = grid.current;
    if (event.button !== 0 || !tile || !list || picked) return;
    const from = positionOf(tile);
    const start = { x: event.clientX + window.scrollX, y: event.clientY + window.scrollY };
    const pointer = { x: event.clientX, y: event.clientY };
    let dragging = false;
    let to = from;
    let frame = 0;

    const follow = () => {
      const [x, y] = [pointer.x + window.scrollX, pointer.y + window.scrollY];
      tile.style.transform = `translate(${x - start.x}px, ${y - start.y}px)`;
      const box = list.getBoundingClientRect();
      const columns = columnsOf(list);
      // All pages take up equal space, so the place follows from a division.
      const [wide, high] = [(box.width + 8) / columns, tile.offsetHeight + 8];
      const row = Math.max(0, Math.min(Math.ceil(count / columns) - 1, Math.floor((pointer.y - box.top) / high)));
      const gap = Math.max(0, Math.min(columns, Math.round((pointer.x - box.left) / wide)));
      const before = Math.min(count, row * columns + gap);
      to = before > from ? before - 1 : before;
      showLine(from, to);
    };
    const scroll = () => {
      const up = Math.max(0, SCROLL_ZONE - pointer.y) / SCROLL_ZONE;
      const down = Math.max(0, pointer.y - window.innerHeight + SCROLL_ZONE) / SCROLL_ZONE;
      if (up || down) {
        window.scrollBy({ top: Math.min(1, down) * SCROLL_SPEED - Math.min(1, up) * SCROLL_SPEED, behavior: "instant" });
        follow();
      }
      frame = requestAnimationFrame(scroll);
    };
    const move = (moved: globalThis.PointerEvent) => {
      Object.assign(pointer, { x: moved.clientX, y: moved.clientY });
      if (!dragging) {
        if (Math.hypot(moved.clientX + window.scrollX - start.x, moved.clientY + window.scrollY - start.y) < DRAG_DISTANCE) return;
        dragging = true;
        tile.classList.add(styles.moving ?? "");
        frame = requestAnimationFrame(scroll);
      }
      moved.preventDefault();
      follow();
    };
    const end = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", escape, true);
      tile.classList.remove(styles.moving ?? "");
      tile.style.transform = "";
      showLine(0, undefined);
      stopDragging.current = undefined;
    };
    const up = () => {
      const moved = dragging;
      end();
      if (moved) drop(from, to);
    };
    const escape = (key: globalThis.KeyboardEvent) => {
      if (key.key === "Escape") end();
    };
    stopDragging.current = end;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", end);
    window.addEventListener("keydown", escape, true);
  };

  return (
    <div className={styles.column}>
      <p className="visually-hidden" id="reorder-help">
        Press Space to pick up a page. Move it with the arrow keys. Press Space to drop it, or Escape to cancel.
      </p>
      <div style={{ position: "relative" }}>
        <ol ref={grid} className={styles.grid} aria-label="Pages in their new order" onKeyDown={keyDown} onPointerDown={pointerDown} onBlur={letGo}>
          {order.map((page, position) => (
            <MovablePage key={page} previews={previews} page={page} position={position} reachable={position === current} picked={position === picked?.from} />
          ))}
        </ol>
        <div ref={line} className={styles.line} hidden data-testid="landing-line" />
      </div>
    </div>
  );
}

interface MovablePageProps {
  previews: PreviewSession | undefined;
  page: number;
  position: number;
  reachable: boolean;
  picked: boolean;
}

const MovablePage = memo(function MovablePage({ previews, page, position, reachable, picked }: MovablePageProps) {
  return (
    <li className={`${styles.page} ${styles.movable}`} data-position={position} data-picked={picked}>
      <PagePicture previews={previews} page={page} {...PREVIEW} />
      <div className={styles.foot}>
        <button type="button" className={styles.handle} tabIndex={reachable ? 0 : -1} aria-label={`Move page ${page + 1}`} aria-describedby="reorder-help" title="Drag to move this page">
          <Icon name="handle" />
        </button>
        <span className={styles.label}>
          <strong>{page + 1}</strong>
        </span>
      </div>
    </li>
  );
});
