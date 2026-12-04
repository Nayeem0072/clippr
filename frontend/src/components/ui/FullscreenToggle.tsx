import { Button } from "./Button";

const ExpandIcon = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const CollapseIcon = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M6 2v4H2M14 6h-4V2M10 14v-4h4M2 10h4v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** The "Full screen" / "Exit full screen" button for the paste editors and viewer (see useFullscreen). */
export function FullscreenToggle({ full, onToggle, label = "Full screen", size }: {
  full: boolean; onToggle: () => void; label?: string; size?: "sm";
}) {
  return (
    <Button
      variant="ghost"
      size={size}
      onClick={onToggle}
      aria-pressed={full}
      aria-label={full ? `Exit ${label.toLowerCase()}` : label}
      title={full ? "Exit (Esc)" : label}
      className="fullscreen-toggle"
    >
      {full ? <CollapseIcon /> : <ExpandIcon />}
      <span className="fullscreen-toggle-label">{full ? "Exit" : label}</span>
    </Button>
  );
}
