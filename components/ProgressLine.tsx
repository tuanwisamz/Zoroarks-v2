import { useEffect, useState } from "react";
import styles from "./ProgressLine.module.css";

/** Shows that work goes on, when nothing can say how much is left. */
function Seconds() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((past) => past + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return seconds > 0 && `${seconds} s`;
}

/** A thin line with its percentage and a status in words. It moves only when real progress is made. */
export function ProgressLine({ label, percent }: { label: string; percent?: number }) {
  return (
    <div className={styles.progress}>
      <div className={styles.words}>
        <span>{label}</span>
        <span className={styles.percent}>{percent === undefined ? <Seconds key={label} /> : `${percent}%`}</span>
      </div>
      <div className={styles.track} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
        <div className={styles.done} style={{ width: `${percent ?? 0}%` }} />
      </div>
    </div>
  );
}
