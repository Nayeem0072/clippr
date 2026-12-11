import { forwardRef } from "react";

/** A bar of icon buttons in groups split by `DockSep`; each button's label shows as a tooltip on hover/focus. */
export function IconDock({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="icon-dock" role="toolbar" aria-label={label}>
      {children}
    </div>
  );
}

export function DockSep() {
  return <span className="icon-dock-sep" aria-hidden="true" />;
}

interface DockButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Accessible name and tooltip. */
  label: string;
  /** Short text shown beside the icon (e.g. "PDF"). */
  text?: string;
  active?: boolean;
  danger?: boolean;
  loading?: boolean;
}

export const DockButton = forwardRef<HTMLButtonElement, DockButtonProps>(
  ({ label, text, active, danger, loading, disabled, className = "", children, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      data-tip={label}
      disabled={disabled || loading}
      className={`icon-dock-btn${text ? " has-text" : ""}${active ? " on" : ""}${danger ? " danger" : ""} ${className}`}
      {...props}
    >
      {loading ? (
        <svg className="animate-spin" width="14" height="14" fill="none" viewBox="0 0 24 24" aria-hidden="true">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
        </svg>
      ) : children}
      {text && <span>{text}</span>}
    </button>
  )
);
DockButton.displayName = "DockButton";
