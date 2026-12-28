import styles from "./Summary.module.css";

/** Names on the left, values on the right. */
export function Summary({ facts }: { facts: Record<string, number | string> }) {
  return (
    <dl className={styles.summary}>
      {Object.entries(facts).map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{typeof value === "number" ? value.toLocaleString("en") : value}</dd>
        </div>
      ))}
    </dl>
  );
}
