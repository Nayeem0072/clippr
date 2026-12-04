import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { focusQuery } from "../../api/focus";
import { useAuth } from "../../hooks/useAuth";
import { focusReason } from "../../lib/focus";

/**
 * The top of the user's focus list under the new-paste editor: one row of small links
 * (sideways scroll on phones). New activity (a teammate's change, new comments) is in the accent.
 * Hidden when empty.
 */
export function JumpBackIn() {
  const { user } = useAuth();
  const { data } = useQuery(focusQuery(5));
  const items = data?.items ?? [];
  if (items.length === 0) return null;
  return (
    <nav className="jump-back-in" aria-labelledby="jump-back-in-title">
      <h2 id="jump-back-in-title" className="focus-section-title">Jump back in</h2>
      <ul className="jump-back-in-list">
        {items.map((i) => {
          const fresh = i.reasons.updated_since_seen || i.reasons.new_comments > 0;
          const note = fresh
            ? i.reasons.new_comments > 0
              ? `${i.reasons.new_comments} new comment${i.reasons.new_comments === 1 ? "" : "s"}`
              : "changed"
            : null;
          return (
            <li key={i.slug}>
              <Link to={`/docs/${i.slug}`} className="jump-back-in-link" title={focusReason(i.reasons) || undefined}>
                <span className="jump-back-in-name">{i.title || "Untitled"}</span>
                {note && <span className="jump-back-in-note"> · {note}</span>}
              </Link>
            </li>
          );
        })}
        <li className="jump-back-in-more">
          <Link to={`/${user?.handle ?? ""}`} className="jump-back-in-all">Activities →</Link>
        </li>
      </ul>
    </nav>
  );
}
