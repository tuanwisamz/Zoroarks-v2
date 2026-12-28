import styles from "./Star.module.css";

const CENTER = 90;
const round = (value: number) => Math.round(value * 100) / 100;

function point(radius: number, step: number, steps: number): string {
  const angle = (2 * Math.PI * step) / steps - Math.PI / 2;
  return `${round(CENTER + radius * Math.cos(angle))} ${round(CENTER + radius * Math.sin(angle))}`;
}

const tips = Array.from({ length: 8 }, (_, index) => point(34, index, 8));
const outline = Array.from({ length: 16 }, (_, index) => point(index % 2 === 0 ? 34 : 15, index, 16));
const star = `M${outline.join("L")}Z${tips.map((tip) => `M${CENTER} ${CENTER}L${tip}`).join("")}`;

/** Between two points of the star there are three rays, the middle one longest. */
const rays = Array.from({ length: 32 }, (_, index) => index)
  .filter((index) => index % 4 !== 0)
  .map((index) => ({ from: point(40, index, 32), to: point(index % 4 === 2 ? 86 : 72, index, 32) }));

/** The one bold element of the design. Its rays reach outward while files are held over the drop area. */
export function Star({ reaching }: { reaching: boolean }) {
  return (
    <svg width="180" height="180" viewBox="0 0 180 180" className={styles.star} data-reaching={reaching} aria-hidden="true">
      <path d={star} />
      {rays.map(({ from, to }) => (
        <path key={to} d={`M${from}L${to}`} pathLength={1} className={styles.ray} />
      ))}
    </svg>
  );
}
