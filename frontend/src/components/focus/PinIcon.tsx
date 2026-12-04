export const PinIcon = ({ filled = false, size = 12 }: { filled?: boolean; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 12 12" fill={filled ? "currentColor" : "none"} aria-hidden="true">
    <path d="M4.5 1.5h3l-.5 3 2 1.5v1H3v-1l2-1.5-.5-3zM6 7v3.5" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" strokeLinecap="round" />
  </svg>
);
