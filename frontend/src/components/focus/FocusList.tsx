import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { focusApi, type FocusItem } from "../../api/focus";
import { focusReason, pinLabel } from "../../lib/focus";
import { useToast } from "../ui/Toast";

export const PinIcon = ({ filled = false, size = 12 }: { filled?: boolean; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 12 12" fill={filled ? "currentColor" : "none"} aria-hidden="true">
    <path d="M4.5 1.5h3l-.5 3 2 1.5v1H3v-1l2-1.5-.5-3zM6 7v3.5" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" strokeLinecap="round" />
  </svg>
);

/** A sideways row of focus cards ("Jump back in" above the editor): title, why, pin, "changed" dot. */
export function FocusList({ items }: { items: FocusItem[] }) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const unpin = useMutation({
    mutationFn: (slug: string) => focusApi.unpin(slug),
    onSuccess: (_r, slug) => {
      qc.invalidateQueries({ queryKey: ["focus"] });
      qc.setQueryData(["focus-pin", slug], { pinned: false, expires_at: null });
    },
    onError: (err: any) => toast(err.message ?? "Could not unpin", "error"),
  });

  return (
    <ul className="focus-list compact">
      {items.map((item) => {
        const reason = focusReason(item.reasons);
        return (
          <li key={item.slug} className="focus-row">
            <Link to={`/docs/${item.slug}`} className="focus-row-link">
              <span className="focus-row-title">
                {item.reasons.updated_since_seen && (
                  <span className="focus-dot" title="Changed since you last looked" aria-label="Changed since you last looked" />
                )}
                <span className="focus-row-name">{item.title || "Untitled"}</span>
              </span>
              {reason && <span className="focus-row-meta">{reason}</span>}
            </Link>
            {item.pin && (
              <button
                type="button"
                className="focus-pin-badge"
                onClick={() => unpin.mutate(item.slug)}
                disabled={unpin.isPending && unpin.variables === item.slug}
                title="Unpin"
                aria-label={`${pinLabel(item.pin.expires_at)}. Unpin ${item.title}`}
              >
                <PinIcon filled />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
