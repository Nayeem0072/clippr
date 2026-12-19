import { useEffect, useRef, useState } from "react";
import { useIsMobile } from "../../hooks/useIsMobile";
import { formatDay } from "../../lib/planner";
import { BottomSheet } from "../ui/BottomSheet";
import PlannerToday from "../planner/PlannerToday";
import PlannerPastDays from "../planner/PlannerPastDays";

interface IProps {
  open: boolean;
  onClose: () => void;
  /** Today's local date, `YYYY-MM-DD`. */
  today: string;
}

/** The Daily Planner over the Mux panes: a drawer on the right on desktop, a bottom sheet on phones. */
export function PlannerDrawer({ open, onClose, today }: IProps) {
  const isMobile = useIsMobile();
  const [past, setPast] = useState(false);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<number | null>(null);
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open || isMobile) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      const inside = ref.current?.contains(document.activeElement) || document.activeElement === document.body;
      if (e.key === "Escape" && inside && !e.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [open, isMobile, onClose]);

  const body = (
    <>
      <p className="mux-planner-date">{formatDay(today, "long")}</p>
      <div role="tablist" aria-label="Days" className="pastes-tabs">
        <button type="button" role="tab" aria-selected={!past} className={`pastes-tab${!past ? " active" : ""}`} onClick={() => setPast(false)}>
          Today
        </button>
        <button type="button" role="tab" aria-selected={past} className={`pastes-tab${past ? " active" : ""}`} onClick={() => setPast(true)}>
          Previous days
        </button>
      </div>
      <div className="mux-planner-body">
        {past ? (
          <PlannerPastDays today={today} openDay={openDay} highlight={highlight} onToggle={(d) => { setOpenDay(d === openDay ? null : d); setHighlight(null); }} />
        ) : (
          <PlannerToday today={today} onOpenDay={(d, id) => { setPast(true); setOpenDay(d); setHighlight(id); }} />
        )}
      </div>
    </>
  );

  if (isMobile) return <BottomSheet open={open} onClose={onClose} title="Daily Planner">{body}</BottomSheet>;
  if (!open) return null;
  return (
    <aside ref={ref} className="mux-planner" role="dialog" aria-label="Daily Planner" tabIndex={-1}>
      <header className="mux-planner-head">
        <h2 className="mux-planner-title">Daily Planner</h2>
        <button type="button" className="mux-icon-btn" aria-label="Close planner" title="Close (Esc)" onClick={onClose}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      {body}
    </aside>
  );
}
