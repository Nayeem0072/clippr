import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { libraryApi, type LibraryItem } from "../../api/library";
import { savedApi } from "../../api/saved";
import { useAuth } from "../../hooks/useAuth";
import { useConnectClaudeTip, usePageTip } from "../../hooks/useTips";
import { useToast } from "../../components/ui/Toast";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { EmptyState } from "../../components/ui/EmptyState";
import { PageLoader, Spinner } from "../../components/ui/Spinner";
import { shortWhen } from "../../lib/utils";
import { ListFilters } from "../../components/ui/ListFilters";
import { useListFilters } from "../../hooks/useListFilters";
import { filterParams } from "../../lib/listFilters";
import { inLibraryTab, libraryHow, libraryTags, parseLibraryView, type LibraryTab } from "../../lib/library";

const PAGE = 30;

const TABS: { id: LibraryTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "shared", label: "Shared with me" },
  { id: "saved", label: "Saved" },
];

const HINTS: Record<LibraryTab, string> = {
  all: "Your pastes, most recently changed first. Pastes you saved stay on top.",
  shared: "Pastes people sent you or shared privately with you. Unread ones come first; opening a paste marks it read.",
  saved: "Pastes you saved. They stay until you unsave them.",
};

/** Library: your pastes (saved ones on top), Shared with me and Saved (tabs in ?view=). */
export default function LibraryPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  usePageTip(["library-shared", ...useConnectClaudeTip()]);
  const [params, setParams] = useSearchParams();
  const view = parseLibraryView(params.get("view"));
  const setView = (v: LibraryTab) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (v === "all") next.delete("view");
      else next.set("view", v);
      return next;
    }, { replace: true });

  const [filter, setFilter] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(filter.trim()), 250);
    return () => clearTimeout(t);
  }, [filter]);

  const filters = useListFilters(["kind", "privacy", "group"]);

  const q = useInfiniteQuery({
    queryKey: ["library", view, debounced, filterParams(filters.filter)],
    queryFn: ({ pageParam }) => libraryApi.list(view, pageParam, PAGE, debounced || undefined, filters.filter),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.has_more ? last.page + 1 : undefined),
    placeholderData: (prev) => prev,
    staleTime: 0, // opening a paste marks it read; show that when you come back
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["library"] });
    qc.invalidateQueries({ queryKey: ["library-unread"] });
    qc.invalidateQueries({ queryKey: ["unread-count"] });
    qc.invalidateQueries({ queryKey: ["notifications"] });
  };

  const readAll = useMutation({
    mutationFn: libraryApi.readAll,
    onSuccess: refresh,
    onError: () => toast("Could not mark them read", "error"),
  });

  const counts = q.data?.pages[0]?.counts;
  const items = (q.data?.pages ?? []).flatMap((p) => p.items);
  // A stale page from another tab (placeholderData) shouldn't flash under this tab's heading.
  const showingOtherTab = q.isPlaceholderData && q.data?.pages[0] && !items.every((i) => inLibraryTab(i, view));

  return (
    <div style={{ maxWidth: 1000, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
      <header style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: "var(--color-ink)", margin: "0 0 4px" }}>Library</h1>
          <p style={{ fontSize: 13, color: "var(--color-ink-2)", margin: 0 }}>
            Your pastes, what other people gave you, and what you kept
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {!!counts?.unread && (
            <Button variant="secondary" size="sm" loading={readAll.isPending} onClick={() => readAll.mutate()}>
              Mark all read
            </Button>
          )}
          <Link to="/new"><Button size="sm">New paste</Button></Link>
        </div>
      </header>

      <div className="pastes-toolbar">
        <div role="tablist" aria-label="Which pastes" className="pastes-tabs">
          {TABS.map((t) => {
            // Shared shows how many are unread (as the accent badge) while there are any.
            const unreadBadge = t.id === "shared" && !!counts?.unread;
            const count = unreadBadge ? counts?.unread : counts?.[t.id];
            return (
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
                {!!count && (
                  <span
                    className={`pastes-tab-count${unreadBadge ? " accent" : ""}`}
                    aria-label={unreadBadge ? `${count} unread` : undefined}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <div className="list-tools">
          <div className="list-tools-search">
            <Input
              aria-label="Filter by title or person"
              placeholder="Title or person…"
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

      <p style={{ margin: 0, fontSize: 12, color: "var(--color-ink-2)" }}>{HINTS[view]}</p>

      {q.isLoading || showingOtherTab ? (
        <PageLoader />
      ) : q.isError ? (
        <EmptyState title="Couldn't load your library" description="Check your connection and try again." />
      ) : items.length === 0 ? (
        <Empty view={view} filtered={!!debounced || filters.count > 0} />
      ) : (
        <div role="tabpanel" className="paste-rows">
          {items.map((item) => (
            <LibraryRow key={item.slug} item={item} me={user?.handle} onChanged={refresh} />
          ))}
          {q.hasNextPage && (
            <div style={{ display: "flex", justifyContent: "center", paddingTop: 12 }}>
              <Button variant="ghost" size="sm" loading={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>
                Load more
              </Button>
            </div>
          )}
          {q.isFetching && !q.isFetchingNextPage && (
            <div style={{ display: "flex", justifyContent: "center", paddingTop: 8 }}><Spinner /></div>
          )}
        </div>
      )}
    </div>
  );
}

function LibraryRow({ item, me, onChanged }: { item: LibraryItem; me?: string; onChanged: () => void }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const saved = item.saved_at !== null;
  const who = item.sent?.by_handle ?? item.shared?.by_handle ?? item.owner_handle;
  const message = item.sent?.message?.replace(/\s+/g, " ").trim();

  const toggleSave = useMutation({
    mutationFn: () => (saved ? savedApi.unsave(item.slug) : savedApi.save(item.slug)),
    onSuccess: () => {
      qc.setQueryData(["saved-check", item.slug], { is_saved: !saved });
      qc.invalidateQueries({ queryKey: ["saved"] });
      onChanged();
    },
    onError: (err: any) => toast(err?.message ?? "Could not save", "error"),
  });

  return (
    <div className={`paste-row library-row${item.unread ? " unread" : ""}`}>
      <span
        className={`paste-row-dot${item.unread ? " on" : ""}`}
        role={item.unread ? "img" : undefined}
        aria-label={item.unread ? "Unread" : undefined}
        title={item.unread ? "Unread" : undefined}
      />
      <span className="library-avatar" aria-hidden="true">{who[0]?.toUpperCase()}</span>
      <div className="paste-row-main">
        <Link to={`/docs/${item.slug}`} className="paste-row-link">{item.title || "Untitled"}</Link>
        <span className="library-how">
          {libraryTags(item).map((t) => (
            <span key={t.label} className={`library-tag${t.accent ? " accent" : ""}`}>{t.label}</span>
          ))}
          <span>{libraryHow(item, me)}</span>
          <span className="library-meta">· {item.language}{item.mine && <> · {item.privacy}</>}</span>
        </span>
        {message && <span className="library-msg">“{message}”</span>}
      </div>
      <span className="paste-row-when" title={new Date(item.at * 1000).toLocaleString()}>{shortWhen(item.at)}</span>
      <button
        type="button"
        className={`paste-row-pin library-save${saved ? " on" : ""}`}
        aria-label={saved ? `Remove “${item.title || "Untitled"}” from saved` : `Save “${item.title || "Untitled"}”`}
        aria-pressed={saved}
        title={saved ? "Remove from saved" : "Save"}
        disabled={toggleSave.isPending}
        onClick={() => toggleSave.mutate()}
      >
        <svg width="13" height="13" viewBox="0 0 12 12" fill={saved ? "currentColor" : "none"} aria-hidden="true">
          <path d="M2 2h8a1 1 0 011 1v7.5L6.5 8.25 2 10.5V3a1 1 0 011-1z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
        </svg>
      </button>
    </div>
  );
}

function Empty({ view, filtered }: { view: LibraryTab; filtered: boolean }) {
  if (filtered) return <EmptyState title="No results" description="Nothing here matches your filter." />;
  if (view === "shared")
    return <EmptyState title="Nothing shared with you yet" description="When someone sends you a paste or shares a private one with you, it shows up here." />;
  if (view === "saved")
    return <EmptyState title="Nothing saved yet" description="Press Save on any paste to keep it here." />;
  return (
    <EmptyState
      title="No pastes yet"
      description="Your pastes and the ones you save collect here."
      action={<Link to="/new"><Button>Create Paste</Button></Link>}
    />
  );
}
