import type { ReactNode } from "react";
import styles from "./ToolLayout.module.css";

interface ToolLayoutProps {
  title: string;
  description: string;
  /** Before the first file: everything is centered, and there are no options yet. */
  empty: boolean;
  /** Files, or the pages of a file. */
  files: ReactNode;
  options: ReactNode;
  /** Stays in view at the bottom of the options. */
  actions: ReactNode;
}

export function ToolLayout({ title, description, empty, files, options, actions }: ToolLayoutProps) {
  return (
    <>
      <div className={styles.intro} data-empty={empty}>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className={styles.columns} data-empty={empty}>
        {files}
        {!empty && (
          <aside className={styles.panel} aria-label="Options">
            <div className={styles.options}>{options}</div>
            <div className={styles.actions}>{actions}</div>
          </aside>
        )}
      </div>
    </>
  );
}
