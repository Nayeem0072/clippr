import { useQuery } from "@tanstack/react-query";
import { focusApi } from "../../api/focus";
import { FocusList } from "../../components/focus/FocusList";
import { EmptyState } from "../../components/ui/EmptyState";
import { PageLoader } from "../../components/ui/Spinner";

/** /focus: the pastes that matter right now. Pinned first, then by recent activity, which fades after a few days. */
export default function FocusPage() {
  const { data, isLoading } = useQuery({
    queryKey: ["focus", 50],
    queryFn: () => focusApi.list(50),
    refetchOnWindowFocus: true,
  });
  const items = data?.items ?? [];
  const pinned = items.filter((i) => i.pin);
  const recent = items.filter((i) => !i.pin);

  return (
    <div style={{ maxWidth: 900, margin: "0 auto", display: "flex", flexDirection: "column", gap: 24 }}>
      <div>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: "var(--color-ink)", margin: "0 0 4px" }}>Focus</h1>
        <p style={{ fontSize: 13, color: "var(--color-ink-3)", margin: 0, lineHeight: 1.6 }}>
          The pastes you're busy with right now. Opening, editing and commenting (yours and your teammates') move a paste up;
          it fades out over a few days once nobody touches it. Pin one to keep it here.
        </p>
      </div>

      {isLoading ? (
        <PageLoader />
      ) : items.length === 0 ? (
        <EmptyState
          title="Nothing in focus yet"
          description="This fills up as you open, edit and comment on pastes. Pin a paste from its page to keep it here."
        />
      ) : (
        <>
          {pinned.length > 0 && (
            <section className="focus-section" aria-labelledby="focus-pinned">
              <h2 id="focus-pinned" className="focus-section-title">Pinned</h2>
              <FocusList items={pinned} />
            </section>
          )}
          {recent.length > 0 && (
            <section className="focus-section" aria-labelledby="focus-recent">
              <h2 id="focus-recent" className="focus-section-title">Recently important</h2>
              <FocusList items={recent} />
            </section>
          )}
        </>
      )}
    </div>
  );
}
