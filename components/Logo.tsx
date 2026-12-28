/** The letter Z in double lines. Use only at 24 px or larger: app/icon.svg is the small, solid version. */
export function Logo({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke="var(--page-title)" aria-hidden="true">
      <path d="M7 7h34v7L17.500 34H41v7H7v-7l23.500-20H7z" strokeWidth="1.750" strokeLinejoin="miter" />
      <path d="M11 10.500h26M11 37.500h26" strokeWidth="1" />
    </svg>
  );
}
