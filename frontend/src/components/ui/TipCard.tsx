import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { dismissTip, leavePage, setTipsOff } from "../../lib/tips";
import { useCurrentTip } from "../../hooks/useTips";

/** The feature tip on screen, if any (see `lib/tips.ts`). */
export function TipCard() {
  const tip = useCurrentTip();
  const { pathname } = useLocation();
  useEffect(() => { leavePage(pathname); }, [pathname]);
  if (!tip) return null;
  return (
    <aside className="tip-card animate-fade-up" role="status" aria-label="Tip">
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
