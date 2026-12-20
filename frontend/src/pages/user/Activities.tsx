import { Fragment, useMemo, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { focusApi, type FocusItem } from "../../api/focus";
import { usePagedList } from "../../hooks/usePagedList";
import { LoadMore } from "../../components/ui/LoadMore";
import { PinButton } from "../../components/focus/PinButton";
import { ActivityStrip, ActivityStripLegend } from "../../components/focus/ActivityStrip";
import { FocusBoard, FocusBoardLegend } from "../../components/focus/FocusBoard";
import { boardItems } from "../../lib/focusBoard";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { EmptyState } from "../../components/ui/EmptyState";
import { PageLoader } from "../../components/ui/Spinner";
import { formatRelative, shortWhen } from "../../lib/utils";
import { ListFilters } from "../../components/ui/ListFilters";
import { useListFilters } from "../../hooks/useListFilters";
import { filterParams } from "../../lib/listFilters";
import { usePageTip } from "../../hooks/useTips";
import {
  focusReason,
  isFading,
  itemsForView,
  matchesFilter,
  parseView,
  pinLabel,
  type PastesView,
} from "../../lib/focus";

const HINTS: Record<PastesView, string> = {
  focus: "Ranked by what you and your teammates did lately. Pinned pastes come first. The bars show your last 3 weeks on each paste.",
  team: "Pastes where a teammate edited or commented lately.",
};
const LAYOUT_KEY = "clippr-activities-layout";
const savedBoard = () => {
  try {
    return localStorage.getItem(LAYOUT_KEY) === "board";
  } catch {
    return false;
  }
};
const BOARD_HINT = "The same pastes, sized by how much they matter right now. Pinned pastes never get small.";

/** Your own Activities page (your profile URL): Focus (default) and Team activity. All your pastes live in the Library. */
export function Activities({ handle }: { handle: string }) {
  usePageTip(["activities-board", "activities-team", "command-palette"]);
  const [params, setParams] = useSearchParams();
  const view = parseView(params.get("view"));
  const setView = (v: PastesView) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (v === "focus") next.delete("view");
      else next.set("view", v);
      return next;
    }, { replace: true });
  const layout = params.get("layout");
  const board = layout ? layout === "board" : savedBoard();
  const setBoard = (on: boolean) => {
    try {
      localStorage.setItem(LAYOUT_KEY, on ? "board" : "list");
    } catch {}
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (on) next.set("layout", "board");
      else next.delete("layout");
      return next;
    }, { replace: true });
  };

  const [filter, setFilter] = useState("");
  const filters = useListFilters(["kind", "privacy", "group"]);

  // Pages of the focus list (pins first, then by score). Tabs and the filter work on the pages loaded so far.
  const focusQ = usePagedList({
    queryKey: ["focus", "pages", filterParams(filters.filter)],
    fetchPage: (page) => focusApi.list(30, page, filters.filter),
    items: (p) => p.items,
    staleTime: 0,
    refetchOnWindowFocus: true,
    keepPrevious: true,
  });
  const focusItems = focusQ.items;
  const rows = useMemo(
    () => itemsForView(focusItems, view).filter((i) => matchesFilter(i, filter)),
    [view, focusItems, filter]
  );

  // All your pastes moved to the Library; keep old ?view=all links working.
  if (params.get("view") === "all") return <Navigate to="/library" replace />;

  const tabs: { id: PastesView; label: string; count?: number }[] = [
    { id: "focus", label: "Focus" },
    { id: "team", label: "Team activity", count: itemsForView(focusItems, "team").length },
  ];

  const firstFading = view === "focus" ? rows.findIndex((r) => isFading(r)) : -1;

  return (
    <div style={{ maxWidth: 1000, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
      <header style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: "var(--color-ink)", margin: "0 0 4px" }}>Activities</h1>
          <p style={{ fontSize: 13, color: "var(--color-ink-2)", margin: 0 }}>
            What you and your teams worked on lately ·{" "}
            <Link to="/library" style={{ color: "var(--color-blue)", textDecoration: "none" }}>All your pastes</Link>
            {" · "}
            <Link to={`/${handle}?view=profile`} style={{ color: "var(--color-blue)", textDecoration: "none" }}>View public profile</Link>
          </p>
        </div>
        <Link to="/new"><Button>New paste</Button></Link>
      </header>

      <div className="pastes-toolbar">
        <div role="tablist" aria-label="Which pastes" className="pastes-tabs">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={view === t.id}
              className={`pastes-tab${view === t.id ? " active" : ""}`}
              data-tour={`tab-${t.id}`}
              onClick={() => setView(t.id)}
            >
              {t.label}
              {t.count !== undefined && t.count > 0 && <span className="pastes-tab-count">{t.count}</span>}
            </button>
          ))}
        </div>
        <div className="list-tools">
          <LayoutSwitch board={board} onChange={setBoard} />
          <div className="list-tools-search">
            <Input
              aria-label="Filter pastes"
              placeholder="Filter…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              prefix={
                <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                  <circle cx="6" cy="6" r="4" stroke="currentColor" strokeWidth="1.3" />
                  <path d="M9.5 9.5L13 13" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                </svg>
              }
            />
          </div>
          <ListFilters state={filters} />
        </div>
      </div>

      <p style={{ margin: 0, fontSize: 12, color: "var(--color-ink-2)" }}>{board ? BOARD_HINT : HINTS[view]}</p>

      {focusQ.isLoading ? (
        <PageLoader />
      ) : rows.length === 0 && !focusQ.hasNextPage ? (
        <Empty view={view} filtered={!!filter.trim() || filters.count > 0} />
      ) : board ? (
        boardItems(rows).length > 0 ? (
          <div role="tabpanel">
            <FocusBoard items={rows} />
          </div>
        ) : (
          <EmptyState title="Nothing busy right now" description="Quiet pastes stay in the list. Switch to List to see them." />
        )
      ) : (
        <div role="tabpanel" className="paste-rows">
          {rows.map((r, i) => (
            <Fragment key={r.slug}>
              {i === firstFading && (
                <div className="paste-rows-divider" role="separator">
                  <span>Fading out · quiet for a while</span>
                </div>
              )}
              <PasteRow item={r} me={handle} fading={i >= firstFading && firstFading >= 0} />
            </Fragment>
          ))}
        </div>
      )}
      {!focusQ.isLoading && rows.length > 0 && (board ? <FocusBoardLegend /> : <ActivityStripLegend />)}
      {!focusQ.isLoading && (
        <LoadMore hasNextPage={focusQ.hasNextPage} isFetchingNextPage={focusQ.isFetchingNextPage} fetchNextPage={focusQ.fetchNextPage} />
      )}
    </div>
  );
}

function PasteRow({ item: f, me, fading }: { item: FocusItem; me: string; fading: boolean }) {
  const why = [f.pin ? pinLabel(f.pin.expires_at) : "", focusReason(f.reasons)].filter(Boolean).join(" · ");
  const reason = why || `Updated ${formatRelative(f.updated_at)}`;
  const changed = !!f.reasons.updated_since_seen;

  return (
    <div className={`paste-row${fading ? " fading" : ""}`}>
      <span
        className={`paste-row-dot${changed ? " on" : ""}`}
        title={changed ? "Changed since you last looked" : undefined}
        aria-label={changed ? "Changed since you last looked" : undefined}
        role={changed ? "img" : undefined}
      />
      <div className="paste-row-main">
        <Link to={`/docs/${f.slug}`} className="paste-row-link">{f.title || "Untitled"}</Link>
        <span className="paste-row-meta">
          {f.language} · {f.privacy}
          {f.owner_handle !== me && <> · @{f.owner_handle}</>}
        </span>
        <span className="paste-row-why mobile">{reason}</span>
      </div>
      <span className="paste-row-why desktop">{reason}</span>
      <ActivityStrip item={f} />
      <span className="paste-row-when" title={new Date(f.updated_at * 1000).toLocaleString()}>{shortWhen(f.updated_at)}</span>
      <PinButton slug={f.slug} compact known={f.pin ?? null} title={f.title} />
    </div>
  );
}

/** The List / Board switch: two labels around a switch; the board view is kept in ?layout=board and remembered in localStorage. */
function LayoutSwitch({ board, onChange }: { board: boolean; onChange: (board: boolean) => void }) {
  return (
    <div className="layout-switch">
      <button type="button" className={`layout-switch-label${board ? "" : " on"}`} onClick={() => onChange(false)}>List</button>
      <button
        type="button"
        role="switch"
        aria-checked={board}
        aria-label="Board view"
        className={`layout-switch-track${board ? " on" : ""}`}
        onClick={() => onChange(!board)}
      >
        <span className="layout-switch-knob" />
      </button>
      <button type="button" className={`layout-switch-label${board ? " on" : ""}`} onClick={() => onChange(true)}>Board</button>
    </div>
  );
}

function Empty({ view, filtered }: { view: PastesView; filtered: boolean }) {
  if (filtered) return <EmptyState title="No results" description="No pastes here match your filter." />;
  if (view === "team")
    return <EmptyState title="No team activity" description="When a teammate edits or comments on a paste you work on, it shows up here." />;
  return (
    <EmptyState
      title="Nothing in focus yet"
      description="This fills up as you open, edit and comment on pastes. Pin one to keep it here."
      action={<Link to="/library"><Button variant="ghost">See all your pastes</Button></Link>}
    />
  );
}
