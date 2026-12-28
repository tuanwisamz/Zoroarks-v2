"use client";

import { useSyncExternalStore } from "react";
import { THEME_KEY } from "@/lib/startup-script";
import styles from "./ThemeSwitch.module.css";

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const isDark = () => document.documentElement.dataset.theme === "dark";

function setDark(dark: boolean) {
  const theme = dark ? "dark" : "light";
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Storage can be turned off. The theme still changes for this visit.
  }
  listeners.forEach((listener) => listener());
}

export function ThemeSwitch() {
  const dark = useSyncExternalStore(subscribe, isDark, () => false);
  return (
    <button type="button" role="switch" aria-checked={dark} className={styles.switch} onClick={() => setDark(!dark)}>
      Dark mode
      <span className={styles.track} aria-hidden="true">
        <span className={styles.knob} />
      </span>
    </button>
  );
}
