const paths = {
  check: "M4 10.500l4 4 8-9",
  warning: "M10 3l8 14H2zM10 8v4.500M10 14.250v1",
  error: "M10 2.500a7.500 7.500 0 1 1 0 15 7.500 7.500 0 0 1 0-15zM7.250 7.250l5.500 5.500M12.750 7.250l-5.500 5.500",
  info: "M10 2.500a7.500 7.500 0 1 1 0 15 7.500 7.500 0 0 1 0-15zM10 9v5M10 6v1",
  lock: "M4.500 9h11v8h-11zM7 9V6.500a3 3 0 0 1 6 0V9M10 12v2",
  handle: "M4 7h12M4 10h12M4 13h12",
  up: "M10 16V4M5 9l5-5 5 5",
  down: "M10 4v12M5 11l5 5 5-5",
  remove: "M5 5l10 10M15 5L5 15",
  plus: "M10 4v12M4 10h12",
  "turn-left": "M4 4v4h4M4.500 8a6.500 6.500 0 1 1-.500 4",
  "turn-right": "M16 4v4h-4M15.500 8a6.500 6.500 0 1 0 .500 4",
  download: "M10 3v10M5.500 8.500L10 13l4.500-4.500M4 17h12",
} as const;

export type IconName = keyof typeof paths;

/** Always sits beside words or inside a labeled button, so it is hidden from screen readers. */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.500" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}
