import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { docsApi } from "../../api/documents";
import { useAuth } from "../../hooks/useAuth";
import { shortWhen } from "../../lib/utils";

/** Your five most recently changed pastes, under the new-paste editor. Hidden when you have none. */
export function RecentPastes() {
  const { user } = useAuth();
  const { data } = useQuery({
    queryKey: ["my-docs-recent"],
    queryFn: () => docsApi.list(1, 5, { sort: "updated" }),
    enabled: !!user,
    staleTime: 0,
  });
  const docs = data?.docs ?? [];
  if (docs.length === 0) return null;
  return (
    <section className="recent-pastes" aria-labelledby="recent-pastes-title">
      <div className="recent-pastes-head">
        <h2 id="recent-pastes-title" className="focus-section-title">Recent</h2>
        <Link to={`/${user?.handle ?? ""}?view=all`} className="jump-back-in-all">All →</Link>
      </div>
      <ul className="recent-pastes-list">
        {docs.map((d) => {
          const at = d.updated_at ?? d.created_at;
          return (
            <li key={d.slug}>
              <Link to={`/docs/${d.slug}`} className="recent-paste">
                <span className="recent-paste-title">{d.title || "Untitled"}</span>
                <span className="recent-paste-lang">{d.language}</span>
                <span className="recent-paste-when" title={new Date(at * 1000).toLocaleString()}>{shortWhen(at)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
