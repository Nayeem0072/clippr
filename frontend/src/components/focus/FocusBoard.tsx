import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { FocusItem } from "../../api/focus";
import { useIsMobile } from "../../hooks/useIsMobile";
import { focusReason, pinLabel } from "../../lib/focus";
import { BOARD_MAX, BOARD_MAX_MOBILE, PREVIEW_LINES, boardItems, boardWeights, tileTier, titleLines, treemap } from "../../lib/focusBoard";
import { formatRelative } from "../../lib/utils";
import { PinIcon } from "./PinIcon";

const GAP = 6;

/**
 * The Activities board: the focus list as a treemap, each paste's tile sized by its score. Bigger
 * tiles show more of the paste; the largest also show the 3-week activity meter.
 */
export function FocusBoard({ items }: { items: FocusItem[] }) {
  const ref = useRef<HTMLUListElement>(null);
  const [width, setWidth] = useState(0);
  const mobile = useIsMobile();
  const height = mobile ? 680 : 600;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);

  const shown = useMemo(() => boardItems(items, mobile ? BOARD_MAX_MOBILE : BOARD_MAX), [items, mobile]);
  const rects = useMemo(
    () => treemap(boardWeights(shown, mobile ? 0.12 : 0.03), { x: 0, y: 0, w: width, h: height }),
    [shown, width, height, mobile]
  );

  return (
    <ul ref={ref} className="focus-board" style={{ height }} aria-label="Pastes sized by how much they matter right now">
      {width > 0 &&
        shown.map((item, i) => {
          const r = rects[i];
          const tile = { w: r.w - GAP, h: r.h - GAP };
          const tier = tileTier({ x: 0, y: 0, ...tile });
          return (
            <li
              key={item.slug}
              className="focus-tile-wrap"
              style={{ left: r.x + GAP / 2, top: r.y + GAP / 2, width: tile.w, height: tile.h }}
            >
              <Tile item={item} tier={tier} lines={titleLines(tier, tile.h, mobile)} />
            </li>
          );
        })}
    </ul>
  );
}

function Tile({ item, tier, lines: titleClamp }: { item: FocusItem; tier: ReturnType<typeof tileTier>; lines: number }) {
  const lines = (item.preview ?? []).slice(0, PREVIEW_LINES[tier]).map((l) => l.replace(/\t/g, "  ·  "));
  const reason = focusReason(item.reasons) || `Updated ${formatRelative(item.updated_at)}`;
  const team = !!item.reasons.last_other;

  return (
    <Link to={`/docs/${item.slug}`} className={`focus-tile ${tier}`}>
      <span className="focus-tile-head">
        <span className="focus-tile-kind">{item.language}</span>
        {item.pin && (
          <span className="focus-tile-pin" title={pinLabel(item.pin.expires_at)} aria-label={pinLabel(item.pin.expires_at)} role="img">
            <PinIcon filled size={13} />
          </span>
        )}
      </span>
      <span className="focus-tile-title" style={{ WebkitLineClamp: titleClamp }}>{item.title || "Untitled"}</span>
      {lines.length > 0 && (
        <span className="focus-tile-preview">
          {lines.map((l, i) => (
            <span key={i}>{l}</span>
          ))}
        </span>
      )}
      {tier !== "title" && (
        <span className="focus-tile-meta">
          {team && <span className="focus-tile-team" aria-hidden="true" />}
          <span>{reason}</span>
        </span>
      )}
      {tier === "large" && <Meter days={item.activity.days} />}
    </Link>
  );
}

/** One bar per day for 3 weeks: accent for days with your activity, amber for days only teammates acted. */
function Meter({ days }: { days: FocusItem["activity"]["days"] }) {
  if (!days?.you.length) return null;
  return (
    <span className="focus-tile-meter" aria-hidden="true">
      {days.you.map((you, i) => {
        const team = days.team[i];
        const n = Math.min(you + team, 4);
        return <span key={i} className={`focus-meter-bar${you === 0 && team > 0 ? " team" : ""}${n === 0 ? " empty" : ""}`} style={{ height: `${25 + n * 18.75}%` }} />;
      })}
    </span>
  );
}

/** The board's key: the two meter colours. */
export function FocusBoardLegend() {
  return (
    <p className="focus-board-legend">
      <span><span className="focus-meter-bar" aria-hidden="true" />Days you worked on it</span>
      <span><span className="focus-meter-bar team" aria-hidden="true" />Days only a teammate did</span>
      <span>Bigger tile = more of your attention lately. Quiet pastes stay in the list.</span>
    </p>
  );
}
