import { Link, useParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { groupsApi } from "../../api/groups";
import { useAuth } from "../../hooks/useAuth";
import { RoleBadge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { PageLoader } from "../../components/ui/Spinner";
import { useToast } from "../../components/ui/Toast";
import { formatDate } from "../../lib/utils";
import { LoadMore } from "../../components/ui/LoadMore";
import { usePagedList } from "../../hooks/usePagedList";

export default function GroupMembersPage() {
  const { slug } = useParams<{ slug: string }>();
  const { user } = useAuth();
  const qc = useQueryClient();
  const { toast } = useToast();

  const q = usePagedList({
    queryKey: ["group-members", slug],
    fetchPage: (page) => groupsApi.getMembers(slug!, page),
    items: (p) => p.members,
  });

  const promote = useMutation({
    mutationFn: ({ userId, role }: { userId: number; role: string }) =>
      groupsApi.updateMember(slug!, userId, role),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["group-members", slug] }),
    onError: (e: any) => toast(e.message, "error"),
  });

  const remove = useMutation({
    mutationFn: (userId: number) => groupsApi.removeMember(slug!, userId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["group-members", slug] }),
    onError: (e: any) => toast(e.message, "error"),
  });

  if (q.isLoading) return <PageLoader />;

  const members = q.items;
  const my_role = q.first?.my_role;
  const isAdminOrAbove = my_role === "owner" || my_role === "admin";

  return (
    <div className="page-col" style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <h1 style={{ fontSize: 22, fontWeight: 700, color: "var(--color-ink)", margin: 0 }}>
        Members{q.total !== undefined && <span style={{ fontSize: 14, fontWeight: 500, color: "var(--color-ink-3)" }}> · {q.total}</span>}
      </h1>

      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {members.map((m) => (
          <div key={m.id} className="pp-card" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px" }}>
            <Link to={`/${m.handle}`} style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0, textDecoration: "none" }}>
              <div style={{
                width: 36, height: 36, borderRadius: 10,
                background: "var(--gradient-brand)",
                display: "flex", alignItems: "center", justifyContent: "center",
                fontSize: 14, fontWeight: 700, color: "#fff",
              }}>
                {(m.display_name ?? m.handle)[0].toUpperCase()}
              </div>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 2 }}>
                  <span style={{ fontSize: 14, fontWeight: 600, color: "var(--color-ink)", fontFamily: "monospace" }}>@{m.handle}</span>
                  {m.display_name && <span style={{ fontSize: 12, color: "var(--color-ink-3)" }}>{m.display_name}</span>}
                  <RoleBadge role={m.role} />
                </div>
                <p style={{ fontSize: 12, color: "var(--color-ink-3)", margin: 0 }}>Joined {formatDate(m.joined_at)}</p>
              </div>
            </Link>

            {isAdminOrAbove && m.id !== user?.id && m.role !== "owner" && (
              <div style={{ display: "flex", gap: 8 }}>
                {m.role === "member" ? (
                  <Button variant="ghost" size="sm" onClick={() => promote.mutate({ userId: m.id, role: "admin" })}>
                    Make Admin
                  </Button>
                ) : (
                  <Button variant="ghost" size="sm" onClick={() => promote.mutate({ userId: m.id, role: "member" })}>
                    Demote
                  </Button>
                )}
                <Button variant="danger" size="sm" onClick={() => remove.mutate(m.id)}>
                  Remove
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>
      <LoadMore hasNextPage={q.hasNextPage} isFetchingNextPage={q.isFetchingNextPage} fetchNextPage={q.fetchNextPage} />
    </div>
  );
}
