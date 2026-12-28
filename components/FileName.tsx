import { splitName } from "@/lib/files/format";
import styles from "./FileName.module.css";

/** Long names lose their middle, so the ending of the file stays visible. */
export function FileName({ name }: { name: string }) {
  const { start, end } = splitName(name);
  return (
    <span className={styles.name} title={name} dir="auto">
      <span className={styles.start}>{start}</span>
      {end && <span className={styles.end}>{end}</span>}
    </span>
  );
}
