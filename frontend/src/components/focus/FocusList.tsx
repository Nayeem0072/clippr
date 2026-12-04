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

/** Pastes in the user's focus list: title, why it's there, pin and "changed since you looked". */
export function FocusList({ items, compact = false }: { items: FocusItem[]; compact?: boolean }) {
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
    <ul className={`focus-list${compact ? " compact" : ""}`}>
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
              {!compact && (
                <span className="focus-row-meta">
                  {reason && <span className="focus-row-reason">{reason} · </span>}
                  @{item.owner_handle} · {item.language}
                </span>
              )}
              {compact && reason && <span className="focus-row-meta">{reason}</span>}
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
                {!compact && <span>{pinLabel(item.pin.expires_at)}</span>}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
