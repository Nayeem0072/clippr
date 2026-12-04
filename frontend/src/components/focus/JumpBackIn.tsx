import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { focusQuery } from "../../api/focus";
import { useAuth } from "../../hooks/useAuth";
import { FocusList } from "./FocusList";

/** The top of the user's focus list, shown above the new-paste editor. Hidden when empty. */
export function JumpBackIn() {
  const { user } = useAuth();
  const { data } = useQuery(focusQuery(5));
  const items = data?.items ?? [];
  if (items.length === 0) return null;
  return (
    <section className="jump-back-in" aria-labelledby="jump-back-in-title">
      <div className="jump-back-in-head">
        <h2 id="jump-back-in-title" className="focus-section-title">Jump back in</h2>
        <Link to={`/${user?.handle ?? ""}`} className="jump-back-in-all">See all →</Link>
      </div>
      <FocusList items={items} />
    </section>
  );
}
