import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { plannerApi, type PlannerTask } from "../../api/planner";
import { formatDay, moveItem } from "../../lib/planner";
import { useToast } from "../ui/Toast";
import { Button } from "../ui/Button";
import { Spinner } from "../ui/Spinner";
import DropTaskPanel from "./DropTaskPanel";
import { requestTip } from "../../lib/tips";

interface IProps {
  /** Today's local date, `YYYY-MM-DD`. */
  today: string;
  /** Opens a carried-over task's first day in place; without it the tag links to the Planner page. */
  onOpenDay?: (day: string, taskId: number) => void;
}

type TodayData = { date: string; tasks: PlannerTask[] };

const HandleIcon = () => (
  <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor">
    {[3, 7, 11].map((y) => (
      <g key={y}>
        <circle cx="3" cy={y} r="1.2" />
        <circle cx="7" cy={y} r="1.2" />
      </g>
    ))}
  </svg>
);

/** Today's planner list: add, tick, reorder (drag or Alt+↑/↓), delete, and drop carried-over tasks. */
export default function PlannerToday({ today, onOpenDay }: IProps) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const key = ["planner", today];
  const q = useQuery({ queryKey: key, queryFn: () => plannerApi.today(today) });
  const tasks = q.data?.tasks ?? [];

  const [draft, setDraft] = useState("");
  const [dropping, setDropping] = useState<number | null>(null);
  const [dragId, setDragId] = useState<number | null>(null);
  const rowEls = useRef(new Map<number, HTMLLIElement>());
  const orderAtGrab = useRef("");

  const setTasks = (f: (t: PlannerTask[]) => PlannerTask[]) =>
    qc.setQueryData<TodayData>(key, (d) => (d ? { ...d, tasks: f(d.tasks) } : d));
  const currentTasks = () => qc.getQueryData<TodayData>(key)?.tasks ?? [];
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["planner"] });
    qc.invalidateQueries({ queryKey: ["planner-days"] });
    qc.invalidateQueries({ queryKey: ["planner-day"] });
  };
  const onError = (fallback: string) => (e: Error) => {
    toast(e.message || fallback, "error");
    refresh();
  };

  const add = useMutation({
    mutationFn: (text: string) => plannerApi.add(today, text),
    onSuccess: ({ task }) => {
      setTasks((t) => [...t, task]);
      setDraft("");
      requestTip("planner-task");
    },
    onError: onError("Could not add the task"),
  });
  const tick = useMutation({
    mutationFn: ({ id, done }: { id: number; done: boolean }) => plannerApi.setDone(today, id, done),
    scope: { id: "planner-tick" },
    onError: onError("Could not save that"),
  });
  const remove = useMutation({
    mutationFn: (id: number) => plannerApi.remove(today, id),
    onMutate: (id) => setTasks((t) => t.filter((x) => x.id !== id)),
    onError: onError("Could not delete the task"),
  });
  const drop = useMutation({
    mutationFn: ({ id, note }: { id: number; note: string }) => plannerApi.drop(today, id, note),
    onMutate: ({ id }) => {
      setDropping(null);
      setTasks((t) => t.filter((x) => x.id !== id));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["planner-day"] }),
    onError: onError("Could not remove the task"),
  });
  const reorder = useMutation({
    mutationFn: (ids: number[]) => plannerApi.reorder(ids),
    scope: { id: "planner-order" },
    onError: onError("Could not save the new order"),
  });

  const moveTo = (from: number, to: number) => setTasks((t) => moveItem(t, from, to));
  const saveOrder = () => {
    const ids = currentTasks().map((t) => t.id);
    if (ids.length) reorder.mutate(ids);
  };

  useEffect(() => {
    if (dragId == null) return;
    const onMove = (e: PointerEvent) => {
      const list = currentTasks();
      const above = list.filter((x) => (rowEls.current.get(x.id)?.getBoundingClientRect().top ?? Infinity) <= e.clientY);
      moveTo(list.findIndex((x) => x.id === dragId), Math.max(0, above.length - 1));
    };
    const end = () => {
      setDragId(null);
      if (currentTasks().map((t) => t.id).join() !== orderAtGrab.current) saveOrder();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, [dragId]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (text) add.mutate(text);
  };

  const done = tasks.filter((t) => t.done).length;
  const carried = tasks.filter((t) => t.first_day < today && !t.done).length;

  return (
    <section aria-label="Today" className="planner-card">
      <form onSubmit={submit} className="planner-add">
        <input
          className="pp-input"
          aria-label="New task"
          placeholder="Add a task for today…"
          maxLength={500}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <Button type="submit" loading={add.isPending} disabled={!draft.trim()}>Add</Button>
      </form>

      {q.isLoading ? (
        <div style={{ display: "flex", justifyContent: "center", padding: 24 }}><Spinner /></div>
      ) : q.isError ? (
        <p className="planner-empty">Could not load today's tasks.</p>
      ) : tasks.length === 0 ? (
        <p className="planner-empty">Nothing planned yet. Add your first task above.</p>
      ) : (
        <>
          <div className="planner-summary">
            <span>{done} of {tasks.length} done</span>
            {carried > 0 && <span>{carried} carried over</span>}
          </div>
          <ul className="checklist-list" data-testid="planner-today">
            {tasks.map((t) => {
              const isCarried = t.first_day < today;
              return (
                <li
                  key={t.id}
                  ref={(el) => {
                    if (el) rowEls.current.set(t.id, el);
                    else rowEls.current.delete(t.id);
                  }}
                  className={`checklist-row planner-row${dragId === t.id ? " dragging" : ""}${t.done ? " done" : ""}`}
                >
                  <span
                    className="checklist-handle"
                    title="Drag to reorder (or Alt+↑/↓)"
                    aria-hidden="true"
                    data-testid="planner-handle"
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.preventDefault();
                      orderAtGrab.current = currentTasks().map((x) => x.id).join();
                      setDragId(t.id);
                    }}
                  >
                    <HandleIcon />
                  </span>
                  <input
                    type="checkbox"
                    className="checklist-box"
                    id={`planner-task-${t.id}`}
                    checked={t.done}
                    aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setTasks((list) => list.map((x) => (x.id === t.id ? { ...x, done: checked } : x)));
                      tick.mutate({ id: t.id, done: checked });
                    }}
                    onKeyDown={(e) => {
                      if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
                      e.preventDefault();
                      const list = currentTasks();
                      const from = list.findIndex((x) => x.id === t.id);
                      const to = e.key === "ArrowUp" ? from - 1 : from + 1;
                      if (to < 0 || to >= list.length) return;
                      moveTo(from, to);
                      saveOrder();
                    }}
                  />
                  <label htmlFor={`planner-task-${t.id}`} className="planner-text">{t.text}</label>
                  {isCarried && !t.done && onOpenDay && (
                    <button
                      type="button"
                      className="planner-from"
                      title="Open the day this task was first planned"
                      onClick={() => onOpenDay(t.first_day, t.id)}
                    >
                      from {formatDay(t.first_day)}
                    </button>
                  )}
                  {isCarried && !t.done && !onOpenDay && (
                    <Link
                      className="planner-from"
                      to={`/planner?view=past&day=${t.first_day}&task=${t.id}`}
                      title="Open the day this task was first planned"
                    >
                      from {formatDay(t.first_day)}
                    </Link>
                  )}
                  {!(isCarried && t.done) && (
                    <button
                      type="button"
                      className="mux-icon-btn checklist-remove"
                      aria-label={`${isCarried ? "Drop" : "Delete"} ${t.text}`}
                      title={isCarried ? "Drop" : "Delete"}
                      onClick={() => (isCarried ? setDropping(dropping === t.id ? null : t.id) : remove.mutate(t.id))}
                    >
                      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                        <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                      </svg>
                    </button>
                  )}
                  {dropping === t.id && (
                    <DropTaskPanel text={t.text} onDrop={(note) => drop.mutate({ id: t.id, note })} onKeep={() => setDropping(null)} />
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
