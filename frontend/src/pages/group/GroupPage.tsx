import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { groupsApi } from "../../api/groups";
import { useAuth } from "../../hooks/useAuth";
import { DocCard } from "../../components/document/DocCard";
import { Button } from "../../components/ui/Button";
import { Badge } from "../../components/ui/Badge";
import { PageLoader } from "../../components/ui/Spinner";
import { EmptyState } from "../../components/ui/EmptyState";
import { collectionsApi } from "../../api/collections";
import { NewCollectionModal } from "../../components/collection";
import { CollectionGrid } from "../collections/CollectionsPage";
import { LoadMore } from "../../components/ui/LoadMore";
import { usePagedList } from "../../hooks/usePagedList";
import { fetchAllPages } from "../../api/paging";
import { ListFilters } from "../../components/ui/ListFilters";
import { useListFilters } from "../../hooks/useListFilters";
import { filterParams } from "../../lib/listFilters";

export default function GroupPage() {
  const { slug } = useParams<{ slug: string }>();
  const { user } = useAuth();

  const { data, isLoading, error } = useQuery({
    queryKey: ["group", slug],
    queryFn: () => groupsApi.get(slug!),
  });

  // Every paste here is a group paste of this group, so filter by kind and author.
  const filters = useListFilters(["kind", "author"]);
  const docsQ = usePagedList({
    queryKey: ["group-docs", slug, filterParams(filters.filter)],
    fetchPage: (page) => groupsApi.getDocuments(slug!, page, undefined, filters.filter),
    items: (p) => p.documents,
    enabled: !!data,
    keepPrevious: true,
  });
  const { data: members } = useQuery({
    queryKey: ["group-members-all", slug],
    queryFn: () => fetchAllPages((page) => groupsApi.getMembers(slug!, page, 100), (p) => p.members, 5),
    enabled: !!data?.role,
    staleTime: 60_000,
  });
  const authors = (members?.items ?? []).map((m) => ({
    handle: m.handle,
    label: m.display_name ? `${m.display_name} (@${m.handle})` : `@${m.handle}`,
  }));
  const groupDocs = docsQ.items;

  const [creating, setCreating] = useState(false);
  const groupId = data?.group.id;
  const { data: colData } = useQuery({
    queryKey: ["collections", "group", groupId],
    queryFn: () => collectionsApi.list(groupId),
    enabled: !!data?.role && groupId !== undefined,
  });

  if (isLoading) return <PageLoader />;
  if (error) return (
    <div style={{ textAlign: "center", padding: "64px 24px" }}>
      <p style={{ color: "var(--color-ink-3)", fontSize: 14 }}>{(error as any).message}</p>
    </div>
  );

  const { group, role, member_count } = data!;
  const isAdminOrAbove = role === "owner" || role === "admin";

  return (
    <div className="page-col" style={{ display: "flex", flexDirection: "column", gap: 32 }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px 20px", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 240px", minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6, flexWrap: "wrap" }}>
            <div style={{
              width: 40, height: 40, borderRadius: 12,
              background: "var(--gradient-brand)",
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: 18, fontWeight: 700, color: "#fff", flexShrink: 0,
            }}>
              {group.name[0].toUpperCase()}
            </div>
            <h1 style={{ fontSize: 22, fontWeight: 700, color: "var(--color-ink)", margin: 0, minWidth: 0, overflowWrap: "anywhere" }}>{group.name}</h1>
            {group.visibility === "private" && <Badge variant="default">Private</Badge>}
            {role && <Badge variant="orange">{role}</Badge>}
          </div>
          <p style={{ fontSize: 13, color: "var(--color-ink-3)", margin: "0 0 6px", fontFamily: "monospace" }}>/{group.slug}</p>
          {group.description && <p style={{ fontSize: 14, color: "var(--color-ink-2)", margin: "0 0 4px" }}>{group.description}</p>}
          <p style={{ fontSize: 12, color: "var(--color-ink-3)", margin: 0 }}>
            {member_count} member{member_count !== 1 ? "s" : ""}
          </p>
        </div>

        {isAdminOrAbove && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link to={`/groups/${slug}/invites`}>
              <Button variant="ghost" size="sm">Invites</Button>
            </Link>
            <Link to={`/groups/${slug}/requests`}>
              <Button variant="ghost" size="sm">Requests</Button>
            </Link>
            <Link to={`/groups/${slug}/settings`}>
              <Button variant="ghost" size="sm">Settings</Button>
            </Link>
          </div>
        )}
      </div>

      {/* Nav tabs */}
      {role && (
        <div style={{ display: "flex", gap: 4, borderBottom: "1px solid var(--color-border)", paddingBottom: 0 }}>
          {[
            { label: "Pastes", href: `/groups/${slug}` },
            { label: "Members", href: `/groups/${slug}/members` },
          ].map((tab) => (
            <Link
              key={tab.href}
              to={tab.href}
              style={{
                padding: "8px 14px", fontSize: 14, color: "var(--color-ink-2)",
                textDecoration: "none", borderBottom: "2px solid transparent",
                transition: "color 150ms",
              }}
            >
              {tab.label}
            </Link>
          ))}
        </div>
      )}

      {/* Group collections (members only) */}
      {role && (
        <section className="collection-section">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <h2 className="collection-section-title">Collections</h2>
            <Button variant="ghost" size="sm" onClick={() => setCreating(true)}>+ New collection</Button>
          </div>
          {colData?.collections.length ? (
            <CollectionGrid collections={colData.collections} />
          ) : (
            <p style={{ fontSize: 13, color: "var(--color-ink-3)", margin: 0 }}>
              No collections yet. Any member can start one and file their group pastes in it.
            </p>
          )}
          <NewCollectionModal
            open={creating}
            onClose={() => setCreating(false)}
            scopes={[{ groupId: group.id, label: group.name }]}
          />
        </section>
      )}

      {/* Docs */}
      <section style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {role && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <h2 className="collection-section-title">Pastes</h2>
            <ListFilters state={filters} authors={authors} />
          </div>
        )}
        {!groupDocs.length && filters.count > 0 ? (
          <EmptyState title="No results" description="No group pastes match the filters." />
        ) : !groupDocs.length ? (
          <EmptyState
            title="No pastes yet"
            description="Group members can create pastes visible only to this group."
          />
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 12 }}>
            {groupDocs.map((r) => (
              <DocCard key={r.slug} {...r} owner_handle={r.owner_handle} />
            ))}
          </div>
        )}
        <LoadMore hasNextPage={docsQ.hasNextPage} isFetchingNextPage={docsQ.isFetchingNextPage} fetchNextPage={docsQ.fetchNextPage} />
      </section>
    </div>
  );
}
