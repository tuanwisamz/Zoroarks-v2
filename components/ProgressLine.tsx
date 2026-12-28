import styles from "./ProgressLine.module.css";

/** A thin line with its percentage and a status in words. It moves only when real progress is made. */
export function ProgressLine({ label, percent }: { label: string; percent: number }) {
  return (
    <div className={styles.progress}>
      <div className={styles.words}>
        <span>{label}</span>
        <span className={styles.percent}>{percent}%</span>
      </div>
      <div className={styles.track} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className={styles.done} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
