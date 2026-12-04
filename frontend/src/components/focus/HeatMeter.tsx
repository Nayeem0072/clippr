import { useId, useState } from "react";
import type { FocusItem } from "../../api/focus";
import { activityLine, heatLevel, pinLabel } from "../../lib/focus";

/**
 * The 5-bar importance meter on Activities rows. Hover, keyboard focus or a tap shows the activity
 * behind it: who opened, edited, commented or mentioned you, and when.
 */
export function HeatMeter({ item }: { item: FocusItem | null }) {
  const tipId = useId();
  const [open, setOpen] = useState(false);
  const level = item ? heatLevel(item.score) : 0;
  const events = item?.activity.events ?? [];
  const more = (item?.activity.total ?? 0) - events.length;

  return (
    <span className={`heat-meter${open ? " open" : ""}`}>
      <button
        type="button"
        className="heat-meter-btn"
        aria-label={`Importance ${level} of 5`}
        aria-describedby={tipId}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
      >
        <span className="paste-row-heat" aria-hidden="true">
          {[1, 2, 3, 4, 5].map((n) => <span key={n} className={n <= level ? "on" : undefined} />)}
        </span>
      </button>
      <span role="tooltip" id={tipId} className="heat-tip">
        <span className="heat-tip-title">Importance {level} of 5</span>
        {item?.pin && <span className="heat-tip-pin">{pinLabel(item.pin.expires_at)}</span>}
        {events.length > 0 ? (
          <ul className="heat-tip-list">
            {events.map((e, i) => <li key={i}>{activityLine(e)}</li>)}
          </ul>
        ) : (
          <span className="heat-tip-empty">No activity in the last 3 weeks</span>
        )}
        {more > 0 && <span className="heat-tip-more">and {more} more in the last 3 weeks</span>}
        <span className="heat-tip-note">Recent activity counts most; a bar drops every few quiet days.</span>
      </span>
    </span>
  );
}
