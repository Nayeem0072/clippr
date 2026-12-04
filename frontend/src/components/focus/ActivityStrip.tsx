import { useId, useRef, useState } from "react";
import type { FocusItem } from "../../api/focus";
import { useIsMobile } from "../../hooks/useIsMobile";
import { activityLine, barShade, heatLevel, pinLabel, stripBars, stripSummary } from "../../lib/focus";

const NO_DAYS = { you: [] as number[], team: [] as number[] };

/**
 * The activity strip on Activities rows: the last 3 weeks of your activity on a paste, one bar per day
 * (7 bars of 3 days each on phones), darker for more; an amber dot above a bar means someone else
 * edited, commented, mentioned or replied to you then. Hover, keyboard focus or a tap shows the events.
 */
export function ActivityStrip({ item }: { item: FocusItem }) {
  const tipId = useId();
  const [open, setOpen] = useState(false);
  const [below, setBelow] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  // The tooltip opens upward; near the top of the scrolling page it would be cut off, so it opens below.
  const place = () => {
    const wrap = wrapRef.current, tip = tipRef.current;
    if (!wrap || !tip) return;
    const r = wrap.getBoundingClientRect();
    const clipTop = Math.max(0, wrap.closest(".app-content")?.getBoundingClientRect().top ?? 0);
    setBelow(r.top - tip.offsetHeight - 10 < clipTop + 8);
  };
  const mobile = useIsMobile();
  const days = item.activity.days ?? NO_DAYS;
  const bars = days.you.length ? stripBars(days, mobile ? 7 : 21) : [];
  const level = heatLevel(item.score);
  const summary = stripSummary(days);
  const active = days.you.filter((n, i) => n + days.team[i] > 0).length;
  const events = item.activity.events;
  const more = item.activity.total - events.length;

  return (
    <span
      ref={wrapRef}
      className={`activity-strip${open ? " open" : ""}${below ? " below" : ""}`}
      onPointerEnter={place}
      onFocus={place}
      onPointerLeave={(e) => !open && !e.currentTarget.contains(document.activeElement) && setBelow(false)}
    >
      <button
        type="button"
        className="activity-strip-btn"
        aria-label={`Active on ${active} of the last ${days.you.length || 21} days. Importance ${level} of 5`}
        aria-describedby={tipId}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
      >
        <span className="activity-strip-bars" aria-hidden="true">
          {bars.map((b, i) => (
            <span key={i} className="activity-strip-day">
              <span className={`activity-strip-team${b.team > 0 ? " on" : ""}`} />
              <span className={`activity-strip-bar s${barShade(b.you)}${b.today ? " today" : ""}`} />
            </span>
          ))}
        </span>
      </button>
      <span role="tooltip" id={tipId} ref={tipRef} className="heat-tip">
        <span className="heat-tip-title">Importance {level} of 5</span>
        {item.pin && <span className="heat-tip-pin">{pinLabel(item.pin.expires_at)}</span>}
        {summary && <span className="heat-tip-summary">{summary}</span>}
        {events.length > 0 ? (
          <ul className="heat-tip-list">
            {events.map((e, i) => (
              <li key={i}>
                <span className={`heat-tip-who${e.by === null ? "" : " team"}`} aria-hidden="true" />
                {activityLine(e)}
              </li>
            ))}
          </ul>
        ) : (
          <span className="heat-tip-empty">No activity in the last 3 weeks</span>
        )}
        {more > 0 && <span className="heat-tip-more">and {more} more in the last 3 weeks</span>}
        <span className="heat-tip-note">
          {mobile ? "7 bars of 3 days each; the last one ends today." : "One bar per day for 3 weeks; the last one is today."}{" "}
          Amber dots: someone else edited or commented.
        </span>
      </span>
    </span>
  );
}

/** The key under the Focus list: what the shades and the amber dot mean. */
export function ActivityStripLegend() {
  const mobile = useIsMobile();
  return (
    <div className="activity-legend">
      <span className="activity-legend-item">
        Less
        <span className="activity-legend-shades" aria-hidden="true">
          {[0, 1, 2, 3].map((s) => <span key={s} className={`activity-strip-bar s${s}`} />)}
        </span>
        More of your activity
      </span>
      <span className="activity-legend-item">
        <span className="activity-strip-team on" aria-hidden="true" />
        Someone else edited or commented then
      </span>
      <span>{mobile ? "7 bars of 3 days each; the last one ends today." : "One bar per day for 3 weeks; the last one is today."}</span>
    </div>
  );
}
