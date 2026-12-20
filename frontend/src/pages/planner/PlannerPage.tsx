import { useSearchParams } from "react-router-dom";
import { useToday } from "../../hooks/useToday";
import { formatDay } from "../../lib/planner";
import PlannerToday from "../../components/planner/PlannerToday";
import PlannerPastDays from "../../components/planner/PlannerPastDays";
import { usePageTip } from "../../hooks/useTips";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Daily Planner: today's to-do list, and previous days (`?view=past`, open day in `?day=`, highlighted task in `?task=`). */
export default function PlannerPage() {
  usePageTip(["planner"]);
  const today = useToday();
  const [params, setParams] = useSearchParams();
  const past = params.get("view") === "past";
  const day = params.get("day");
  const openDay = day && DAY.test(day) ? day : null;
  const task = Number(params.get("task"));

  const showToday = () => setParams({}, { replace: true });
  const showPast = () => setParams({ view: "past" }, { replace: true });
  const toggleDay = (d: string) => setParams(d === openDay ? { view: "past" } : { view: "past", day: d }, { replace: true });

  return (
    <div className="page-col" style={{ maxWidth: 760, display: "flex", flexDirection: "column", gap: 18 }}>
      <header style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: "var(--color-ink)", margin: "0 0 4px" }}>Daily Planner</h1>
          <p style={{ fontSize: 13, color: "var(--color-ink-2)", margin: 0 }}>
            {formatDay(today, "long")}
          </p>
        </div>
        <div role="tablist" aria-label="Days" className="pastes-tabs">
          <button type="button" role="tab" aria-selected={!past} className={`pastes-tab${!past ? " active" : ""}`} onClick={showToday}>
            Today
          </button>
          <button type="button" role="tab" aria-selected={past} className={`pastes-tab${past ? " active" : ""}`} onClick={showPast}>
            Previous days
          </button>
        </div>
      </header>
      {past ? (
        <PlannerPastDays today={today} openDay={openDay} highlight={Number.isInteger(task) && task > 0 ? task : null} onToggle={toggleDay} />
      ) : (
        <PlannerToday today={today} />
      )}
    </div>
  );
}
