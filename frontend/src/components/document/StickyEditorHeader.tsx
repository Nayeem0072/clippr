import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

interface StickyEditorHeaderProps {
  title: string;
  subtitle?: ReactNode;
  /** Buttons on the right (Save, Cancel, ...). */
  children: ReactNode;
  /**
   * Controls shown in place of the title on wide screens (the new-paste kind tabs). The title
   * then stays for screen readers, and on phones it shows with these on a row of their own.
   */
  lead?: ReactNode;
}

/**
 * Page header for the paste editors (New / Edit). It sticks to the top while scrolling so
 * Save stays reachable on long pastes; once stuck it compacts and shows a divider.
 *
 * Compacting makes the header shorter, which would pull the page up by the same amount. On a
 * page only a little taller than the screen that shrinks the scroll range, the browser clamps
 * the scroll back, the header un-sticks, grows again, and the page jumps up and down. So while
 * stuck a spacer after the header makes up the lost height: the page's layout never changes.
 */
export function StickyEditorHeader({ title, subtitle, children, lead }: StickyEditorHeaderProps) {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const fullHeight = useRef(0);
  const [stuck, setStuck] = useState(false);
  const [spacer, setSpacer] = useState(0);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Track the header's height while it isn't stuck (it changes with width and the kind tabs).
  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (!el.classList.contains("stuck")) fullHeight.current = el.offsetHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Before paint, fill the height the compact header gave up.
  useLayoutEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    if (!stuck) {
      fullHeight.current = el.offsetHeight;
      setSpacer(0);
      return;
    }
    setSpacer(Math.max(0, fullHeight.current - el.offsetHeight));
  }, [stuck]);

  return (
    <>
      {/* Zero-height marker: once it scrolls out of view, the header below is stuck. */}
      <div ref={sentinelRef} aria-hidden="true" />
      <div ref={headerRef} className={`editor-header${stuck ? " stuck" : ""}${lead ? " has-lead" : ""}`} data-testid="editor-header">
        <div className="editor-header-text" style={{ minWidth: 0 }}>
          <h1 className="editor-header-title">{title}</h1>
          {subtitle && <p className="editor-header-sub">{subtitle}</p>}
        </div>
        {lead && <div className="editor-header-lead">{lead}</div>}
        <div className="editor-header-actions">{children}</div>
      </div>
      {spacer > 0 && <div aria-hidden="true" style={{ height: spacer }} data-testid="editor-header-spacer" />}
    </>
  );
}
