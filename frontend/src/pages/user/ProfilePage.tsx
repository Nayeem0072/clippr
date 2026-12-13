import { useEffect, useState } from "react";
import { useParams, Link, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { usePagedList } from "../../hooks/usePagedList";
import { LoadMore } from "../../components/ui/LoadMore";
import { usersApi, type KindCounts, type ProfileDoc } from "../../api/users";
import { useAuth } from "../../hooks/useAuth";
import { Input } from "../../components/ui/Input";
import { Button } from "../../components/ui/Button";
import { PageLoader } from "../../components/ui/Spinner";
import { EmptyState } from "../../components/ui/EmptyState";
import { PinIcon } from "../../components/focus/PinIcon";
import { FilterField, FilterPopover } from "../../components/ui/ListFilters";
import { formatDate, formatRelative } from "../../lib/utils";
import { languageLabel } from "../../lib/pasteSettings";
import { Activities } from "./Activities";
import { useListFilters } from "../../hooks/useListFilters";
import { filterParams, KIND_OPTIONS } from "../../lib/listFilters";

const MAX_PINS = 6;
const KIND_NAMES: Record<string, string> = { markdown: "Markdown", diagram: "Diagram", checklist: "Checklist", sheet: "Sheet" };
const kindName = (language: string) => KIND_NAMES[language] ?? languageLabel(language);
const VISIBILITY_OPTIONS = [
  { value: "public", label: "Public" },
  { value: "group", label: "Group" },
];

export default function ProfilePage() {
  const { handle } = useParams<{ handle: string }>();
  const { user: me } = useAuth();
  const [params] = useSearchParams();
  const queryClient = useQueryClient();

  const ownPage = !!me && me.handle === handle;
  const editing = ownPage && params.get("view") === "profile";

  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  const filters = useListFilters(["kind", "privacy"]);
  const list = usePagedList({
    queryKey: ["profile", handle, filterParams(filters.filter), q],
    fetchPage: (page) => usersApi.getProfile(handle!, page, undefined, filters.filter, q),
    items: (p) => p.docs,
    enabled: !ownPage || editing,
    keepPrevious: true,
  });

  const pinMutation = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["profile", handle] }),
  });

  if (ownPage && !editing) return <Activities handle={me!.handle} />;
  if (list.isLoading) return <PageLoader />;
  if (list.error || !list.first) return (
    <div style={{ textAlign: "center", padding: "64px 24px" }}>
      <p style={{ color: "var(--color-ink-2)", fontSize: 14 }}>{(list.error as Error | null)?.message ?? "Couldn't load this profile."}</p>
    </div>
  );

  const { user, pins, kind_counts } = list.first;
  const docs = list.items;
  const name = user.display_name ?? user.handle;
  const totalPastes = Object.values(kind_counts).reduce((a, b) => a + b, 0);
  const pinned = new Set(pins.map((p) => p.slug));
  const kind = filters.filter.kind;
  const setKind = (k: string) => filters.set("kind", k === kind ? "" : k);
  const filtered = !!q || filters.count > 0;

  const pin = (slug: string) => pinMutation.mutate(() => usersApi.pinToProfile(slug));
  const unpin = (slug: string) => pinMutation.mutate(() => usersApi.unpinFromProfile(slug));
  const move = (i: number, by: -1 | 1) => {
    const order = pins.map((p) => p.slug);
    [order[i], order[i + by]] = [order[i + by], order[i]];
    pinMutation.mutate(() => usersApi.reorderProfilePins(order));
  };

  return (
    <div className="page-col" style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      {editing && (
        <div className="profile-edit-note" role="status">
          <span style={{ flex: "1 1 280px" }}>
            This is your public profile. Pin up to {MAX_PINS} pastes to show them first. Private pastes never show here; group pastes show only to that group's members.
          </span>
          <Link to={`/${me!.handle}`}><Button size="sm">Done</Button></Link>
        </div>
      )}

      <div className="profile-layout">
        <aside className="profile-side">
          <div className="profile-id">
            <div className="profile-avatar" aria-hidden="true">{name[0].toUpperCase()}</div>
            <div style={{ minWidth: 0 }}>
              <h1 className="profile-name">{name}</h1>
              <p className="profile-handle">
                <span className="profile-mono">@{user.handle}</span>
                <span className="profile-joined-inline"> · Joined {formatDate(user.created_at)}</span>
              </p>
            </div>
          </div>
          {user.bio && <p className="profile-bio">{user.bio}</p>}
          <div className="profile-stats">
            <div className="profile-stat"><strong>{totalPastes}</strong><span>{totalPastes === 1 ? "paste" : "pastes"}</span></div>
            <div className="profile-stat"><strong>{pins.length}</strong><span>pinned</span></div>
          </div>
          <p className="profile-joined">Joined {formatDate(user.created_at)}</p>
          {editing && <Link to="/settings" className="profile-edit-link">Edit name and bio</Link>}
          <nav className="profile-kinds" aria-label="Kinds">
            <span className="profile-section-label">Kinds</span>
            {KIND_OPTIONS.map((o) => (
              <button
                key={o.value}
                type="button"
                aria-pressed={kind === o.value}
                className={`profile-kind${kind === o.value ? " on" : ""}`}
                onClick={() => setKind(o.value)}
              >
                <span>{o.label}</span>
                <span className="profile-kind-count">{kind_counts[o.value as keyof KindCounts]}</span>
              </button>
            ))}
          </nav>
        </aside>

        <main className="profile-main">
          {pins.length > 0 && (
            <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <h2 className="profile-h2">Pinned {editing && <span className="profile-h2-note">{pins.length} of {MAX_PINS}</span>}</h2>
              <div className="profile-pins">
                {pins.map((p, i) => (
                  <div key={p.slug} className="profile-pin">
                    <Link to={`/docs/${p.slug}`} className="profile-pin-link">
                      <span className="profile-pin-title"><PinIcon filled size={12} />{p.title}</span>
                      {p.excerpt && <span className="profile-pin-excerpt">{p.excerpt}</span>}
                      <DocMeta doc={p} />
                    </Link>
                    {editing && (
                      <div className="profile-pin-tools">
                        <button type="button" className="filter-chip" disabled={i === 0 || pinMutation.isPending} onClick={() => move(i, -1)} aria-label={`Move ${p.title} earlier`}>←</button>
                        <button type="button" className="filter-chip" disabled={i === pins.length - 1 || pinMutation.isPending} onClick={() => move(i, 1)} aria-label={`Move ${p.title} later`}>→</button>
                        <button type="button" className="filter-chip" disabled={pinMutation.isPending} onClick={() => unpin(p.slug)}>Unpin</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="profile-tools">
              <div style={{ flex: "1 1 240px", minWidth: 0 }}>
                <Input
                  aria-label={`Search ${name}'s pastes`}
                  placeholder="Find a paste…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  prefix={
                    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
                      <circle cx="6" cy="6" r="4" stroke="currentColor" strokeWidth="1.3" />
                      <path d="M9.5 9.5L13 13" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                    </svg>
                  }
                />
              </div>
              <FilterPopover count={filters.count} onClear={filters.clear}>
                <FilterField label="Kind" value={kind} options={[...KIND_OPTIONS]} onChange={(v) => filters.set("kind", v)} />
                <FilterField label="Visibility" value={filters.filter.privacy} options={VISIBILITY_OPTIONS} onChange={(v) => filters.set("privacy", v)} />
              </FilterPopover>
            </div>

            <div className="profile-kind-chips" role="group" aria-label="Kinds">
              <button type="button" aria-pressed={!kind} className={`filter-chip${!kind ? " on" : ""}`} onClick={() => filters.set("kind", "")}>
                All {totalPastes}
              </button>
              {KIND_OPTIONS.map((o) => (
                <button key={o.value} type="button" aria-pressed={kind === o.value} className={`filter-chip${kind === o.value ? " on" : ""}`} onClick={() => setKind(o.value)}>
                  {o.label} {kind_counts[o.value as keyof KindCounts]}
                </button>
              ))}
            </div>

            {filtered && (
              <p className="profile-result-line">
                <strong>{list.total ?? docs.length}</strong> {list.total === 1 ? "paste" : "pastes"}
                {q && <> matching “{q}”</>}
                {filters.count > 0 && <button type="button" className="filter-pop-clear" onClick={filters.clear}>Clear filters</button>}
              </p>
            )}

            {docs.length === 0 ? (
              filtered
                ? <EmptyState title="No results" description="No pastes match the search or filters." />
                : <EmptyState title="No pastes yet" description={editing ? "Public and group pastes you make show up here." : undefined} />
            ) : (
              <div className="profile-list">
                {docs.map((d) => (
                  <div key={d.slug} className="profile-row">
                    <Link to={`/docs/${d.slug}`} className="profile-row-link">
                      <span className="profile-row-title">{d.title}</span>
                      {d.excerpt && <span className="profile-row-excerpt">{d.excerpt}</span>}
                      <DocMeta doc={d} />
                    </Link>
                    {editing && (
                      pinned.has(d.slug)
                        ? <button type="button" className="filter-chip on" disabled={pinMutation.isPending} onClick={() => unpin(d.slug)}>Pinned</button>
                        : <button
                            type="button"
                            className="filter-chip"
                            disabled={pins.length >= MAX_PINS || pinMutation.isPending}
                            title={pins.length >= MAX_PINS ? `You can pin up to ${MAX_PINS} pastes` : undefined}
                            onClick={() => pin(d.slug)}
                          >
                            Pin
                          </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            <LoadMore hasNextPage={list.hasNextPage} isFetchingNextPage={list.isFetchingNextPage} fetchNextPage={list.fetchNextPage} />
            {pinMutation.error && <p role="alert" className="profile-error">{(pinMutation.error as Error).message}</p>}
          </section>
        </main>
      </div>
    </div>
  );
}

function DocMeta({ doc }: { doc: ProfileDoc }) {
  return (
    <span className="profile-meta">
      {kindName(doc.language)} · updated {formatRelative(doc.updated_at)}
      {doc.privacy === "group" && <span className="profile-group-tag">Group · {doc.group_name ?? "group"}</span>}
    </span>
  );
}
