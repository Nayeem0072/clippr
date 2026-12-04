import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { libraryApi, type LibraryItem, type LibraryView } from "../../api/library";
import { savedApi } from "../../api/saved";
import { useAuth } from "../../hooks/useAuth";
import { useToast } from "../../components/ui/Toast";
import { Button } from "../../components/ui/Button";
import { Input } from "../../components/ui/Input";
import { EmptyState } from "../../components/ui/EmptyState";
import { PageLoader, Spinner } from "../../components/ui/Spinner";
import { shortWhen } from "../../lib/utils";
import { libraryHow, libraryTags, parseLibraryView } from "../../lib/library";

const PAGE = 30;

const TABS: { id: LibraryView; label: string }[] = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "shared", label: "Shared with me" },
  { id: "saved", label: "Saved" },
];

const HINTS: Record<LibraryView, string> = {
  all: "Pastes people sent you, pastes shared privately with you, and pastes you saved. Newest first.",
  unread: "Sent to you and not opened yet. Opening a paste marks it read.",
  shared: "Pastes people sent you or shared privately with you.",
  saved: "Pastes you saved. They stay until you unsave them.",
};

/** Library: Shared with me and Saved in one list (tabs in ?view=). */
export default function LibraryPage() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const view = parseLibraryView(params.get("view"));
  const setView = (v: LibraryView) =>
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

  const q = useInfiniteQuery({
    queryKey: ["library", view, debounced],
    queryFn: ({ pageParam }) => libraryApi.list(view, pageParam, PAGE, debounced || undefined),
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
  const showingOtherTab = q.isPlaceholderData && q.data?.pages[0] && !items.every((i) => tabHas(i, view));

  return (
    <div style={{ maxWidth: 1000, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
      <header style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: "var(--color-ink)", margin: "0 0 4px" }}>Library</h1>
          <p style={{ fontSize: 13, color: "var(--color-ink-2)", margin: 0 }}>
            What other people gave you, and what you kept
          </p>
        </div>
        {!!counts?.unread && (
          <Button variant="secondary" size="sm" loading={readAll.isPending} onClick={() => readAll.mutate()}>
            Mark all read
          </Button>
        )}
      </header>

      <div className="pastes-toolbar">
        <div role="tablist" aria-label="Which pastes" className="pastes-tabs">
          {TABS.map((t) => {
            const count = counts?.[t.id];
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={view === t.id}
                className={`pastes-tab${view === t.id ? " active" : ""}`}
                onClick={() => setView(t.id)}
              >
                {t.label}
                {!!count && <span className={`pastes-tab-count${t.id === "unread" ? " accent" : ""}`}>{count}</span>}
              </button>
            );
          })}
        </div>
        <div style={{ width: 240, maxWidth: "100%" }}>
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
      </div>

      <p style={{ margin: 0, fontSize: 12, color: "var(--color-ink-2)" }}>{HINTS[view]}</p>

      {q.isLoading || showingOtherTab ? (
        <PageLoader />
      ) : q.isError ? (
        <EmptyState title="Couldn't load your library" description="Check your connection and try again." />
      ) : items.length === 0 ? (
        <Empty view={view} filtered={!!debounced} />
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

function tabHas(i: LibraryItem, view: LibraryView): boolean {
  if (view === "unread") return i.unread;
  if (view === "shared") return !!(i.sent || i.shared);
  if (view === "saved") return i.saved_at !== null;
  return true;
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
          <span className="library-meta">· {item.language}</span>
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

function Empty({ view, filtered }: { view: LibraryView; filtered: boolean }) {
  if (filtered) return <EmptyState title="No results" description="Nothing here matches your filter." />;
  if (view === "unread") return <EmptyState title="All caught up" description="Nothing sent to you is waiting to be read." />;
  if (view === "shared")
    return <EmptyState title="Nothing shared with you yet" description="When someone sends you a paste or shares a private one with you, it shows up here." />;
  if (view === "saved")
    return <EmptyState title="Nothing saved yet" description="Press Save on any paste to keep it here." />;
  return (
    <EmptyState
      title="Your library is empty"
      description="Pastes people send or share with you, and pastes you save, collect here."
      action={<Link to="/search"><Button variant="ghost">Find pastes</Button></Link>}
    />
  );
}
