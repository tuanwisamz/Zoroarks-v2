import type { Frame } from "@/engines/mupdf/edit-pages";

export const WHOLE_PAGE: Frame = { left: 0, top: 0, right: 1, bottom: 1 };

/** The sides a handle moves. A corner moves two. */
export type FrameHandle = "top-left" | "top" | "top-right" | "right" | "bottom-right" | "bottom" | "bottom-left" | "left";

/** The frame can never become smaller than this share of the page. */
const SMALLEST = 0.05;
const between = (low: number, value: number, high: number) => Math.max(low, Math.min(high, value));

/** Moves the sides of a handle. The other sides stay where they are. */
export function dragHandle(frame: Frame, handle: FrameHandle, right: number, down: number): Frame {
  const next = { ...frame };
  if (handle.includes("left")) next.left = between(0, frame.left + right, frame.right - SMALLEST);
  if (handle.includes("right")) next.right = between(frame.left + SMALLEST, frame.right + right, 1);
  if (handle.includes("top")) next.top = between(0, frame.top + down, frame.bottom - SMALLEST);
  if (handle.includes("bottom")) next.bottom = between(frame.top + SMALLEST, frame.bottom + down, 1);
  return next;
}

/** Moves the whole frame, without changing its size. */
export function dragFrame(frame: Frame, right: number, down: number): Frame {
  const x = between(-frame.left, right, 1 - frame.right);
  const y = between(-frame.top, down, 1 - frame.bottom);
  return { left: frame.left + x, right: frame.right + x, top: frame.top + y, bottom: frame.bottom + y };
}

export const isWholePage = ({ left, top, right, bottom }: Frame) => left < 0.001 && top < 0.001 && right > 0.999 && bottom > 0.999;

/** How much is trimmed from each side, in words. */
export function trimmed({ left, top, right, bottom }: Frame): Record<"Top" | "Right" | "Bottom" | "Left", string> {
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  return { Top: percent(top), Right: percent(1 - right), Bottom: percent(1 - bottom), Left: percent(left) };
}
