import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { groupsApi } from "../../api/groups";
import { GroupCard } from "../../components/group/GroupCard";
import { Button } from "../../components/ui/Button";
import { PageLoader } from "../../components/ui/Spinner";
import { EmptyState } from "../../components/ui/EmptyState";
import { ApiError } from "../../api/client";
import { FilterField, FilterPopover } from "../../components/ui/ListFilters";
import { usePageTip } from "../../hooks/useTips";

const ROLES = [
  { value: "owner", label: "Owner" },
  { value: "admin", label: "Admin" },
  { value: "member", label: "Member" },
];

export default function GroupListPage() {
  usePageTip(["groups"]);
  const { data, isLoading, error } = useQuery({
    queryKey: ["my-groups"],
    queryFn: () => groupsApi.list(),
    retry: (_, err) => !(err instanceof ApiError && err.status === 401),
  });

  // ?role= shows only the groups where you have that role.
  const [params, setParams] = useSearchParams();
  const role = params.get("role") ?? "";
  const setRole = (v: string) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (v) next.set("role", v);
      else next.delete("role");
      return next;
    }, { replace: true });

  if (isLoading) return <PageLoader />;

  if (error) return (
    <div style={{ textAlign: "center", padding: "64px 24px" }}>
      <p style={{ color: "var(--color-ink-3)", fontSize: 14 }}>{(error as any).message}</p>
    </div>
  );

  const allGroups = data?.groups ?? [];
  const groups = role ? allGroups.filter((g) => g.role === role) : allGroups;

  return (
    <div className="page-col" style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: "var(--color-ink)", margin: "0 0 4px" }}>Groups</h1>
          <p style={{ fontSize: 13, color: "var(--color-ink-3)", margin: 0 }}>Teams and groups you belong to</p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {allGroups.length > 1 && (
            <FilterPopover count={role ? 1 : 0} onClear={() => setRole("")}>
              <FilterField label="Your role" value={role} options={ROLES} onChange={setRole} />
            </FilterPopover>
          )}
          <Link to="/groups/new">
            <Button>+ New Group</Button>
          </Link>
        </div>
      </div>

      {allGroups.length > 0 && groups.length === 0 ? (
        <EmptyState title="No results" description="You don't have that role in any group." />
      ) : groups.length === 0 ? (
        <EmptyState
          title="No groups yet"
          description="Create a group to collaborate with others."
          action={<Link to="/groups/new"><Button>Create Group</Button></Link>}
        />
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 12 }}>
          {groups.map((group) => (
            <GroupCard key={group.id} group={group} role={group.role} />
          ))}
        </div>
      )}
    </div>
  );
}
