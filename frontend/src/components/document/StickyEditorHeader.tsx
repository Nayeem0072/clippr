import { useEffect, useRef, useState, type ReactNode } from "react";

interface StickyEditorHeaderProps {
  title: string;
  subtitle?: ReactNode;
  /** Buttons on the right (Save, Cancel, ...). */
  children: ReactNode;
  /**
   * Controls shown in place of the title on wide screens (the new-paste kind tabs). The title
   * then stays for screen readers. On phones the title shows, and these go on a row of their
   * own below the sticky bar.
   */
  lead?: ReactNode;
}

/**
 * Page header for the paste editors (New / Edit). It sticks to the top while scrolling so
 * Save stays reachable on long pastes; once stuck it shows a divider.
 *
 * Sticking must never change the header's size. A header that shrinks when it sticks moves the
 * page under the finger, which can scroll it back above the sticking point, so it un-sticks,
 * grows, and the page jumps up and down while scrolling slowly. So on phones the kind tabs are
 * not in the sticky bar at all: they sit in a row below it and scroll away with the page.
 */
export function StickyEditorHeader({ title, subtitle, children, lead }: StickyEditorHeaderProps) {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <>
      {/* Zero-height marker: once it scrolls out of view, the header below is stuck. */}
      <div ref={sentinelRef} aria-hidden="true" />
      <div className={`editor-header${stuck ? " stuck" : ""}${lead ? " has-lead" : ""}`} data-testid="editor-header">
        <div className="editor-header-text" style={{ minWidth: 0 }}>
          <h1 className="editor-header-title">{title}</h1>
          {subtitle && <p className="editor-header-sub">{subtitle}</p>}
        </div>
        {lead && <div className="editor-header-lead">{lead}</div>}
        <div className="editor-header-actions">{children}</div>
      </div>
      {/* Phones only (CSS): the lead on its own row, outside the sticky bar. */}
      {lead && <div className="editor-header-lead-row">{lead}</div>}
    </>
  );
}
