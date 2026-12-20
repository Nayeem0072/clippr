import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { dismissTip, findTarget, leavePage, placeTip, setTipsOff } from "../../lib/tips";
import { useCurrentTip } from "../../hooks/useTips";

const MISSING_FRAMES = 15;
const SEARCH_EVERY = 10;

type Place = ReturnType<typeof placeTip> & { top: number; left: number; raised: boolean };

/**
 * The feature tip on screen, if any (see `lib/tips.ts`). A tip with a target sits next to it with
 * an arrow and outlines it, following it as the page scrolls; without one it sits in the corner.
 */
export function TipCard() {
  const tip = useCurrentTip();
  const { pathname } = useLocation();
  const cardRef = useRef<HTMLElement>(null);
  const [place, setPlace] = useState<Place | null>(null);

  useEffect(() => { leavePage(pathname); }, [pathname]);

  useLayoutEffect(() => {
    setPlace(null);
    if (!tip?.target) return;
    let frame = 0;
    let marked: HTMLElement | null = null;
    let last = "";
    let missing = 0;
    const tick = () => {
      const el = marked?.isConnected && marked.getClientRects().length ? marked
        : missing % SEARCH_EVERY === 0 ? findTarget(tip.target!) : null;
      if (el !== marked) {
        marked?.classList.remove("tip-target");
        marked = el;
      }
      if (el && !el.classList.contains("tip-target")) el.classList.add("tip-target");
      const card = cardRef.current;
      missing = el ? 0 : missing + 1;
      if (!el) {
        if (tip.kind === "page" && missing > MISSING_FRAMES) { dismissTip(); return; }
        if (last !== "") { last = ""; setPlace(null); }
      } else if (card) {
        const r = el.getBoundingClientRect();
        const p = placeTip(r, { width: card.offsetWidth, height: card.offsetHeight }, { width: window.innerWidth, height: window.innerHeight });
        const raised = !!el.closest(".is-full");
        const key = `${p.top}|${p.left}|${p.arrowX}|${raised}`;
        if (key !== last) { last = key; setPlace({ ...p, raised }); }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      marked?.classList.remove("tip-target");
    };
  }, [tip]);

  if (!tip) return null;
  const anchored = !!tip.target && !!place;
  return (
    <aside
      ref={cardRef}
      className={`tip-card animate-fade-up${anchored ? ` tip-card--anchored tip-card--${place!.side}` : ""}${place?.raised ? " tip-card--raised" : ""}`}
      style={anchored ? { top: place!.top, left: place!.left, ["--tip-arrow-x" as string]: `${place!.arrowX}px` } : tip.target && tip.kind === "page" ? { visibility: "hidden" } : undefined}
      role="status"
      aria-label="Tip"
    >
      <div className="tip-card-head">
        <span className="tip-card-badge">Tip</span>
        <strong>{tip.title}</strong>
      </div>
      <p>{tip.body}</p>
      <div className="tip-card-actions">
        {tip.link && <Link to={tip.link.to} className="tip-card-link" onClick={dismissTip}>{tip.link.label}</Link>}
        <button type="button" className="tip-card-off" onClick={() => setTipsOff(true)}>Turn off tips</button>
        <button type="button" className="btn-orange tip-card-ok" onClick={dismissTip}>Got it</button>
      </div>
    </aside>
  );
}
