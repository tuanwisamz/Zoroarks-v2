"use client";

import { useEffect, useRef, useState } from "react";
import type { PreviewSession } from "@/lib/pages/preview-session";
import { useNearScreen } from "@/lib/pages/use-near-screen";
import styles from "./PagePicture.module.css";

interface PagePictureProps {
  previews: PreviewSession | undefined;
  /** Position in the file, from 0. */
  page: number;
  /** The space the picture may fill, in CSS pixels. */
  width: number;
  height: number;
  /** Turn to add, clockwise. */
  turn?: number;
  align?: "center" | "top";
  /** Called with the size of the picture on screen, and with undefined while there is none. */
  onSize?: (size: { width: number; height: number } | undefined) => void;
}

const MOST_PIXELS_PER_DOT = 2;

/** Draws one page while it is on screen, and gives the memory back when it is not. */
export function PagePicture({ previews, page, width, height, turn = 0, align = "center", onSize }: PagePictureProps) {
  const space = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const near = useNearScreen(space);
  const [drawn, setDrawn] = useState<{ width: number; height: number } | "failed">();

  useEffect(() => {
    if (!near || !previews) return;
    const density = Math.min(MOST_PIXELS_PER_DOT, window.devicePixelRatio || 1);
    const target = canvas.current;
    const forget = previews.draw(page, width * density, height * density, (picture) => {
      if (!picture || !target) {
        setDrawn("failed");
        onSize?.(undefined);
        return;
      }
      target.width = picture.width;
      target.height = picture.height;
      target.getContext("2d")?.drawImage(picture, 0, 0);
      const size = { width: picture.width / density, height: picture.height / density };
      picture.close();
      setDrawn(size);
      onSize?.(size);
    });
    return () => {
      forget();
      if (target) target.width = target.height = 0;
      setDrawn(undefined);
      onSize?.(undefined);
    };
  }, [near, previews, page, width, height, onSize]);

  const size = typeof drawn === "object" ? drawn : undefined;
  // A page on its side must still fit in the same space.
  const fit = size && turn % 180 !== 0 ? Math.min(1, width / size.height, height / size.width) : 1;
  return (
    <div ref={space} className={styles.space} data-align={align} style={{ width, height }}>
      <canvas
        ref={canvas}
        className={styles.picture}
        hidden={!size}
        style={size && { ...size, transform: turn ? `rotate(${turn}deg) scale(${fit})` : undefined }}
        data-drawn={!!size}
      />
      {!drawn && <div className={styles.waiting} />}
      {drawn === "failed" && <p className={styles.none}>No preview</p>}
    </div>
  );
}
