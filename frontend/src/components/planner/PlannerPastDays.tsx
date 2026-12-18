import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { plannerApi, type PlannerDay } from "../../api/planner";
import { usePagedList } from "../../hooks/usePagedList";
import { formatDay, pastStatus, showsDropNote } from "../../lib/planner";
import { LoadMore } from "../ui/LoadMore";
import { Spinner } from "../ui/Spinner";

interface IProps {
  today: string;
  /** The day shown open (`?day=`); none open when missing. */
  openDay: string | null;
  /** A task to highlight in the open day (`?task=`). */
  highlight: number | null;
  onToggle: (day: string) => void;
}

/** Previous days, newest first; each opens to show its tasks as they ended that day. Read-only. */
export default function PlannerPastDays({ today, openDay, highlight, onToggle }: IProps) {
  const q = usePagedList({
    queryKey: ["planner-days", today],
    fetchPage: (page) => plannerApi.days(today, page),
    items: (p) => p.days,
  });

  if (q.isLoading) return <div style={{ display: "flex", justifyContent: "center", padding: 24 }}><Spinner /></div>;
  if (q.isError) return <p className="planner-empty">Could not load previous days.</p>;

  const days: (PlannerDay | { day: string; total?: undefined; done?: undefined })[] = [...q.items];
  if (openDay && openDay < today && !days.some((d) => d.day === openDay)) days.unshift({ day: openDay });
  if (days.length === 0) return <p className="planner-empty">No previous days yet. Tasks you plan today show up here tomorrow.</p>;

  return (
    <section aria-label="Previous days" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {days.map((d) => (
        <DayCard
          key={d.day}
          today={today}
          day={d.day}
          summary={d.total === undefined ? null : `${d.done} of ${d.total} done`}
          open={d.day === openDay}
          highlight={d.day === openDay ? highlight : null}
          onToggle={() => onToggle(d.day)}
        />
      ))}
      <LoadMore hasNextPage={!!q.hasNextPage} isFetchingNextPage={q.isFetchingNextPage} fetchNextPage={q.fetchNextPage} />
    </section>
  );
}

function DayCard({ today, day, summary, open, highlight, onToggle }: {
  today: string;
  day: string;
  summary: string | null;
  open: boolean;
  highlight: number | null;
  onToggle: () => void;
}) {
  const panelId = `planner-day-${day}`;
  return (
    <div className="planner-card planner-day">
      <button type="button" className="planner-day-head" aria-expanded={open} aria-controls={panelId} onClick={onToggle}>
        <span className="planner-day-name">{formatDay(day, "long")}</span>
        {summary && <span className="planner-day-summary">{summary}</span>}
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" style={{ transform: open ? "rotate(180deg)" : undefined }}>
          <path d="M3 4.5l3 3 3-3" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinecap="round" />
        </svg>
      </button>
      {open && <DayTasks id={panelId} today={today} day={day} highlight={highlight} />}
    </div>
  );
}

function DayTasks({ id, today, day, highlight }: { id: string; today: string; day: string; highlight: number | null }) {
  const q = useQuery({ queryKey: ["planner-day", day, today], queryFn: () => plannerApi.day(today, day) });
  const highlighted = useRef<HTMLLIElement>(null);
  useEffect(() => {
    highlighted.current?.scrollIntoView({ block: "center" });
  }, [q.data]);

  if (q.isLoading) return <div id={id} style={{ padding: 16 }}><Spinner size={16} /></div>;
  if (q.isError) return <p id={id} className="planner-empty">Could not load this day.</p>;
  const tasks = q.data?.tasks ?? [];
  if (tasks.length === 0) return <p id={id} className="planner-empty">No tasks this day.</p>;

  return (
    <ul id={id} className="planner-day-tasks" data-testid="planner-day-tasks">
      {tasks.map((t) => {
        const status = pastStatus(t, day);
        return (
          <li
            key={t.id}
            ref={t.id === highlight ? highlighted : undefined}
            className={`planner-past-task${status === "done" ? " done" : ""}${t.id === highlight ? " highlight" : ""}`}
          >
            <span className={`planner-past-box${status === "done" ? " done" : ""}`} aria-hidden="true">
              {status === "done" && (
                <svg width="10" height="10" viewBox="0 0 10 10"><path d="M2 5.2l2 2 4-4.4" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" /></svg>
              )}
            </span>
            <span className="planner-text">
              {t.text}
              <span className="sr-only">{status === "done" ? " (done)" : " (not done)"}</span>
            </span>
            {status === "carried" && <span className="planner-past-tag">→ carried over</span>}
            {status === "dropped" && <span className="planner-past-tag dropped">dropped {formatDay(t.dropped_day!)}</span>}
            {showsDropNote(t, day) && <p className="planner-note">Note: {t.drop_note}</p>}
          </li>
        );
      })}
    </ul>
  );
}
