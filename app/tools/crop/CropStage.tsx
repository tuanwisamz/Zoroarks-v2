"use client";

import { memo, useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { PagePicture } from "@/components/PagePicture";
import type { Frame } from "@/engines/mupdf/edit-pages";
import { dragFrame, dragHandle, trimmed, type FrameHandle } from "@/lib/pages/frame";
import { nextPosition } from "@/lib/pages/grid-keys";
import type { PreviewSession } from "@/lib/pages/preview-session";
import styles from "./CropStage.module.css";

interface CropStageProps {
  previews: PreviewSession | undefined;
  pages: number;
  page: number;
  onPage: (page: number) => void;
  frame: Frame;
  onFrame: (change: (frame: Frame) => Frame) => void;
  announce: (message: string) => void;
}

const handles: Record<FrameHandle, { label: string; x: number; y: number; cursor: string }> = {
  "top-left": { label: "Top left corner", x: 0, y: 0, cursor: "nwse-resize" },
  top: { label: "Top edge", x: 0.5, y: 0, cursor: "ns-resize" },
  "top-right": { label: "Top right corner", x: 1, y: 0, cursor: "nesw-resize" },
  right: { label: "Right edge", x: 1, y: 0.5, cursor: "ew-resize" },
  "bottom-right": { label: "Bottom right corner", x: 1, y: 1, cursor: "nwse-resize" },
  bottom: { label: "Bottom edge", x: 0.5, y: 1, cursor: "ns-resize" },
  "bottom-left": { label: "Bottom left corner", x: 0, y: 1, cursor: "nesw-resize" },
  left: { label: "Left edge", x: 0, y: 0.5, cursor: "ew-resize" },
};
const STEP = 0.01;
const LARGE_STEP = 0.05;
const HANDLE_SPACE = 40;
/** Header, title and file bar. The whole page should fit below them. */
const SPACE_ABOVE = 340;
const percent = (share: number) => `${share * 100}%`;

/** Follows the space the page may fill. Small changes are ignored, so the page is not drawn again for each. */
function useSpace() {
  const element = useRef<HTMLDivElement>(null);
  const [space, setSpace] = useState<{ width: number; height: number }>();
  useEffect(() => {
    const target = element.current;
    if (!target) return;
    const measure = () => {
      const width = Math.max(200, Math.floor((target.clientWidth - HANDLE_SPACE) / 16) * 16);
      const height = Math.max(400, Math.min(900, Math.floor((window.innerHeight - SPACE_ABOVE) / 16) * 16));
      setSpace((before) => (before?.width === width && before.height === height ? before : { width, height }));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(target);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  return [element, space] as const;
}

/** One large page with the crop frame, and all pages in a strip beside it. */
export function CropStage({ previews, pages, page, onPage, frame, onFrame, announce }: CropStageProps) {
  const [area, space] = useSpace();
  const [size, setSize] = useState<{ width: number; height: number }>();
  const strip = useRef<HTMLDivElement>(null);
  const stop = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => stop.current?.(), []);

  const drag = (event: PointerEvent, change: (start: Frame, right: number, down: number) => Frame) => {
    if (event.button !== 0 || !size) return;
    event.stopPropagation();
    const [x, y] = [event.clientX + window.scrollX, event.clientY + window.scrollY];
    const start = frame;
    const move = (moved: globalThis.PointerEvent) => {
      moved.preventDefault();
      onFrame(() => change(start, (moved.clientX + window.scrollX - x) / size.width, (moved.clientY + window.scrollY - y) / size.height));
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      stop.current = undefined;
    };
    stop.current = end;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };

  const handleKey = (event: KeyboardEvent, handle: FrameHandle) => {
    const step = event.shiftKey ? LARGE_STEP : STEP;
    const [right, down] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key] ?? [];
    if (right === undefined || down === undefined) return;
    event.preventDefault();
    const next = dragHandle(frame, handle, right, down);
    onFrame(() => next);
    const sides = Object.entries(trimmed(next)).filter(([side]) => handle.includes(side.toLowerCase()));
    announce(sides.map(([side, share]) => `${side}: ${share} trimmed`).join(", "));
  };

  const stripKey = (event: KeyboardEvent) => {
    const next = nextPosition(event.key, page, pages, 1);
    if (next === undefined) return;
    event.preventDefault();
    onPage(next);
    const thumb = strip.current?.children[next] as HTMLElement | undefined;
    thumb?.focus();
  };

  const box = { left: percent(frame.left), top: percent(frame.top), width: percent(frame.right - frame.left), height: percent(frame.bottom - frame.top) };

  return (
    <div className={styles.stage}>
      <div
        ref={strip}
        className={styles.strip}
        role="listbox"
        aria-label="Pages"
        style={{ height: space ? space.height + HANDLE_SPACE : 400 }}
        onKeyDown={stripKey}
      >
        {Array.from({ length: pages }, (_, index) => (
          <Thumb key={index} previews={previews} page={index} pages={pages} shown={index === page} onPage={onPage} />
        ))}
      </div>
      <div ref={area} className={styles.large}>
        {space && (
          <div className={styles.paper} style={{ height: space.height }}>
            <PagePicture previews={previews} page={page} width={space.width} height={space.height} align="top" onSize={setSize} />
            {size && (
              <div className={styles.page} style={{ ...size, left: (space.width - size.width) / 2 }}>
                <div className={styles.clip}>
                  <div className={styles.frame} style={box} onPointerDown={(event) => drag(event, dragFrame)} data-testid="crop-frame" />
                </div>
                {(Object.keys(handles) as FrameHandle[]).map((handle) => {
                  const { label, x, y, cursor } = handles[handle];
                  return (
                    <button
                      key={handle}
                      type="button"
                      className={styles.handle}
                      aria-label={label}
                      aria-describedby="crop-help"
                      style={{ left: percent(frame.left + x * (frame.right - frame.left)), top: percent(frame.top + y * (frame.bottom - frame.top)), cursor }}
                      onPointerDown={(event) => drag(event, (start, right, down) => dragHandle(start, handle, right, down))}
                      onKeyDown={(event) => handleKey(event, handle)}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}
        <p id="crop-help" className="visually-hidden">
          Move with the arrow keys. Hold Shift for larger steps.
        </p>
      </div>
    </div>
  );
}

interface ThumbProps {
  previews: PreviewSession | undefined;
  page: number;
  pages: number;
  shown: boolean;
  onPage: (page: number) => void;
}

const Thumb = memo(function Thumb({ previews, page, pages, shown, onPage }: ThumbProps) {
  const choose = useCallback(() => onPage(page), [onPage, page]);
  return (
    <div
      role="option"
      aria-selected={shown}
      aria-label={`Page ${page + 1}`}
      aria-posinset={page + 1}
      aria-setsize={pages}
      tabIndex={shown ? 0 : -1}
      className={styles.thumb}
      onClick={choose}
    >
      <PagePicture previews={previews} page={page} width={72} height={102} />
      {page + 1}
    </div>
  );
});
