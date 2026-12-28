import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import styles from "./Message.module.css";

type Kind = "error" | "warning" | "info" | "success" | "lock";

const icons: Record<Kind, IconName> = { error: "error", warning: "warning", info: "info", success: "check", lock: "lock" };

interface MessageProps {
  kind: Kind;
  /** The most important part, in bold. */
  title?: ReactNode;
  children?: ReactNode;
}

export function Message({ kind, title, children }: MessageProps) {
  return (
    <div className={`${styles.message} ${styles[kind]}`}>
      <Icon name={icons[kind]} />
      <div className={styles.words}>
        {title && <p className={styles.title}>{title}</p>}
        {children}
      </div>
    </div>
  );
}
