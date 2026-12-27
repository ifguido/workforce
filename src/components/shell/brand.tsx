/** Workforce mark: one node leading two, the smallest possible org chart. */
export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="5" r="3" fill="currentColor" />
      <circle cx="5" cy="19" r="3" fill="currentColor" />
      <circle cx="19" cy="19" r="3" fill="currentColor" />
      <path d="M12 8v4M12 12H5v4M12 12h7v4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
