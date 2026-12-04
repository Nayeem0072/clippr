import { Fragment, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { focusQuery, type FocusItem } from "../../api/focus";
import { docsApi } from "../../api/documents";
import { PinButton } from "../../components/focus/PinButton";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { EmptyState } from "../../components/ui/EmptyState";
import { PageLoader, Spinner } from "../../components/ui/Spinner";
import { formatRelative } from "../../lib/utils";
import {
  focusReason,
  heatLevel,
  isFading,
  itemsForView,
  matchesFilter,
  parseView,
  pinLabel,
  type PastesView,
} from "../../lib/focus";

/** One row of the list, from a focus item or a plain paste (All tab). */
type Row = {
  slug: string;
  title: string;
  language: string;
  privacy: string;
  owner_handle: string;
  updated_at: number;
  focus: FocusItem | null;
};

const HINTS: Record<PastesView, string> = {
  focus: "Ranked by what you and your teammates did lately. Bars drop a step every few quiet days.",
  all: "Every paste you own, most recently changed first.",
  pinned: "Pinned pastes stay at the top of Focus until the pin runs out.",
  team: "Pastes where a teammate edited or commented lately.",
};

const ALL_PAGE = 30;

/** Your own My Pastes page: Focus (default), All, Pinned and Team activity in one list. */
export function MyPastes({ handle }: { handle: string }) {
  const [params, setParams] = useSearchParams();
  const view = parseView(params.get("view"));
  const setView = (v: PastesView) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (v === "focus") next.delete("view");
      else next.set("view", v);
      return next;
    }, { replace: true });

  const [filter, setFilter] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(filter.trim()), 250);
    return () => clearTimeout(t);
  }, [filter]);

  const focusQ = useQuery({ ...focusQuery(50), refetchOnWindowFocus: true });
  const allQ = useInfiniteQuery({
    queryKey: ["my-pastes", debounced],
    queryFn: ({ pageParam }) => docsApi.list(pageParam, ALL_PAGE, { sort: "updated", q: debounced || undefined }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.has_more ? last.page + 1 : undefined),
    placeholderData: (prev) => prev, // keep the list while a new filter loads
    staleTime: 0, // edits elsewhere reorder "most recently changed"; refresh on every visit
  });

  const focusItems = focusQ.data?.items ?? [];
  const bySlug = useMemo(() => new Map(focusItems.map((i) => [i.slug, i])), [focusItems]);

  const rows: Row[] = useMemo(() => {
    if (view === "all") {
      return (allQ.data?.pages ?? []).flatMap((p) =>
        p.docs.map((d) => ({
          slug: d.slug,
          title: d.title,
          language: d.language,
          privacy: d.privacy,
          owner_handle: handle,
          updated_at: d.updated_at ?? d.created_at,
          focus: bySlug.get(d.slug) ?? null,
        }))
      );
    }
    return itemsForView(focusItems, view)
      .filter((i) => matchesFilter(i, filter))
      .map((i) => ({ slug: i.slug, title: i.title, language: i.language, privacy: i.privacy, owner_handle: i.owner_handle, updated_at: i.updated_at, focus: i }));
  }, [view, allQ.data, focusItems, bySlug, filter, handle]);

  const total = allQ.data?.pages[0]?.total;
  const tabs: { id: PastesView; label: string; count?: number }[] = [
    { id: "focus", label: "Focus" },
    { id: "all", label: "All", count: debounced ? undefined : total },
    { id: "pinned", label: "Pinned", count: itemsForView(focusItems, "pinned").length },
    { id: "team", label: "Team activity", count: itemsForView(focusItems, "team").length },
  ];

  const loading = view === "all" ? allQ.isLoading : focusQ.isLoading;
  const firstFading = view === "focus" ? rows.findIndex((r) => r.focus && isFading(r.focus)) : -1;

  return (
    <div style={{ maxWidth: 1000, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
      <header style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: "var(--color-ink)", margin: "0 0 4px" }}>My Pastes</h1>
          <p style={{ fontSize: 13, color: "var(--color-ink-2)", margin: 0 }}>
            Yours and your teams', sorted by what matters right now ·{" "}
            <Link to="/settings" style={{ color: "var(--color-blue)", textDecoration: "none" }}>Edit profile</Link>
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
              onClick={() => setView(t.id)}
            >
              {t.label}
              {t.count !== undefined && t.count > 0 && <span className="pastes-tab-count">{t.count}</span>}
            </button>
          ))}
        </div>
        <div style={{ width: 240, maxWidth: "100%" }}>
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
      </div>

      <p style={{ margin: 0, fontSize: 12, color: "var(--color-ink-2)" }}>{HINTS[view]}</p>

      {loading ? (
        <PageLoader />
      ) : rows.length === 0 ? (
        <Empty view={view} filtered={!!filter.trim()} onShowAll={() => setView("all")} />
      ) : (
        <div role="tabpanel" className="paste-rows">
          {rows.map((r, i) => (
            <Fragment key={r.slug}>
              {i === firstFading && (
                <div className="paste-rows-divider" role="separator">
                  <span>Fading out · quiet for a while</span>
                </div>
              )}
              <PasteRow row={r} me={handle} fading={i >= firstFading && firstFading >= 0} />
            </Fragment>
          ))}
          {view === "all" && allQ.hasNextPage && (
            <div style={{ display: "flex", justifyContent: "center", paddingTop: 12 }}>
              <Button variant="ghost" size="sm" loading={allQ.isFetchingNextPage} onClick={() => allQ.fetchNextPage()}>
                Load more
              </Button>
            </div>
          )}
          {view === "all" && allQ.isFetching && !allQ.isFetchingNextPage && (
            <div style={{ display: "flex", justifyContent: "center", paddingTop: 8 }}><Spinner /></div>
          )}
        </div>
      )}
    </div>
  );
}

/** "32m ago", "3d ago", then "Nov 26" (year only when it isn't this year): fits the narrow date column. */
function shortWhen(ts: number): string {
  if (Date.now() / 1000 - ts < 7 * 86400) return formatRelative(ts);
  const d = new Date(ts * 1000);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("en-US", sameYear ? { month: "short", day: "numeric" } : { month: "short", year: "numeric" });
}

function PasteRow({ row, me, fading }: { row: Row; me: string; fading: boolean }) {
  const f = row.focus;
  const level = f ? heatLevel(f.score) : 0;
  const why = f
    ? [f.pin ? pinLabel(f.pin.expires_at) : "", focusReason(f.reasons)].filter(Boolean).join(" · ")
    : "";
  const reason = why || `Updated ${formatRelative(row.updated_at)}`;
  const changed = !!f?.reasons.updated_since_seen;

  return (
    <div className={`paste-row${fading ? " fading" : ""}`}>
      <span
        className={`paste-row-dot${changed ? " on" : ""}`}
        title={changed ? "Changed since you last looked" : undefined}
        aria-label={changed ? "Changed since you last looked" : undefined}
        role={changed ? "img" : undefined}
      />
      <div className="paste-row-main">
        <Link to={`/docs/${row.slug}`} className="paste-row-link">{row.title || "Untitled"}</Link>
        <span className="paste-row-meta">
          {row.language} · {row.privacy}
          {row.owner_handle !== me && <> · @{row.owner_handle}</>}
        </span>
        <span className="paste-row-why mobile">{reason}</span>
      </div>
      <span className="paste-row-why desktop">{reason}</span>
      <span className="paste-row-heat" role="img" aria-label={`Importance ${level} of 5`}>
        {[1, 2, 3, 4, 5].map((n) => <span key={n} className={n <= level ? "on" : undefined} />)}
      </span>
      <span className="paste-row-when" title={new Date(row.updated_at * 1000).toLocaleString()}>{shortWhen(row.updated_at)}</span>
      <PinButton slug={row.slug} compact known={f?.pin ?? null} title={row.title} />
    </div>
  );
}

function Empty({ view, filtered, onShowAll }: { view: PastesView; filtered: boolean; onShowAll: () => void }) {
  if (filtered) return <EmptyState title="No results" description="No pastes here match your filter." />;
  if (view === "pinned")
    return <EmptyState title="Nothing pinned" description="Pin a paste from its row or its page to keep it at the top until the pin runs out." />;
  if (view === "team")
    return <EmptyState title="No team activity" description="When a teammate edits or comments on a paste you work on, it shows up here." />;
  if (view === "all")
    return (
      <EmptyState
        title="No pastes yet"
        description="Create your first paste to share code or configs."
        action={<Link to="/new"><Button>Create Paste</Button></Link>}
      />
    );
  return (
    <EmptyState
      title="Nothing in focus yet"
      description="This fills up as you open, edit and comment on pastes. Pin one to keep it here."
      action={<Button variant="ghost" onClick={onShowAll}>See all pastes</Button>}
    />
  );
}
