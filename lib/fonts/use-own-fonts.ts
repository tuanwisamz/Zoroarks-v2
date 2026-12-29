"use client";

import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import type { Script } from "@/engines/office/fonts-used";
import type { SharedFont } from "@/lib/jobs/protocol";

/** What Chrome and Edge tell about one installed font. */
export interface InstalledFont {
  /** "Segoe UI" */
  family: string;
  /** "Segoe UI Semibold" */
  fullName: string;
  postscriptName: string;
  /** "Bold Italic" */
  style: string;
  blob(): Promise<Blob>;
}

declare global {
  interface Window {
    /** Only in Chrome and Edge. The browser asks the user first. */
    queryLocalFonts?: () => Promise<InstalledFont[]>;
  }
}

/** Fonts with the letters of a script, for Windows, macOS and Linux. The first one that is there gets used. */
const forScript: Record<Script, string[]> = {
  chinese: ["Microsoft YaHei", "SimSun", "PingFang SC", "Noto Sans CJK SC"],
  japanese: ["Yu Gothic", "MS Gothic", "Hiragino Sans", "Noto Sans CJK JP"],
  korean: ["Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans CJK KR"],
  thai: ["Leelawadee UI", "Tahoma", "Thonburi", "Noto Sans Thai"],
  indic: ["Nirmala UI", "Kohinoor Devanagari", "Noto Sans Devanagari"],
  "southeast-asian": ["Leelawadee UI", "Myanmar Text", "Khmer Sangam MN", "Noto Sans Khmer"],
};

const NORMAL_STYLES = /^(regular|normal|book|roman|bold|italic|oblique|bold italic|bold oblique)$/i;

/** Only the fonts a file needs, because each one takes time and memory. */
export function pickFonts(installed: InstalledFont[], names: string[], scripts: Script[]): InstalledFont[] {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const find = (name: string) => {
    const family = installed.filter((font) => same(font.family, name));
    if (family.length === 0) return installed.filter((font) => same(font.fullName, name));
    const normal = family.filter(({ style }) => NORMAL_STYLES.test(style));
    return normal.length > 0 ? normal : family;
  };
  const forScripts = scripts.flatMap((script) => forScript[script].map(find).find((found) => found.length > 0) ?? []);
  return [...new Set([...names.flatMap(find), ...forScripts])];
}

const never = () => () => {};

/** Lets the user lend the fonts of this computer. Off until they ask for it, and off again on the next visit. */
export function useOwnFonts() {
  const supported = useSyncExternalStore(never, () => window.queryLocalFonts !== undefined, () => false);
  const [state, setState] = useState<"off" | "asking" | "on" | "refused">("off");
  const installed = useRef<InstalledFont[]>([]);

  const set = useCallback(async (wanted: boolean) => {
    if (!wanted) {
      installed.current = [];
      setState("off");
      return;
    }
    setState("asking");
    // The list stays empty when the user refuses.
    installed.current = (await window.queryLocalFonts?.().catch(() => [])) ?? [];
    setState(installed.current.length > 0 ? "on" : "refused");
  }, []);

  const filesFor = useCallback(
    (names: string[], scripts: Script[]): Promise<SharedFont[]> =>
      Promise.all(
        pickFonts(installed.current, names, scripts).map(async (font) => ({
          // Some fonts, such as "Calibri Light", are known to Office by their full name.
          family: names.find((name) => name.toLowerCase() === font.fullName.toLowerCase()) ?? font.family,
          name: `${font.postscriptName.replace(/[^\w-]/g, "_")}.ttf`,
          file: await font.blob(),
        })),
      ),
    [],
  );

  return { supported, state, set, filesFor };
}

export type OwnFonts = ReturnType<typeof useOwnFonts>;
