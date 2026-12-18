import type { PlannerTask } from "../api/planner";

/** Reasons offered when dropping a carried-over task. */
export const DROP_REASONS = ["Not needed", "Done elsewhere", "Someone else took it", "Blocked"];

const pad = (n: number) => String(n).padStart(2, "0");

/** The local date of `d` as `YYYY-MM-DD`. */
export function localDay(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function toDate(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** `day` moved by `n` days. */
export function addDays(day: string, n: number): string {
  const d = toDate(day);
  d.setDate(d.getDate() + n);
  return localDay(d);
}

/** "Fri 18 Dec" (short) or "Friday, 18 December" (long). */
export function formatDay(day: string, style: "short" | "long" = "short"): string {
  const opts: Intl.DateTimeFormatOptions =
    style === "short" ? { weekday: "short", day: "numeric", month: "short" } : { weekday: "long", day: "numeric", month: "long" };
  return toDate(day).toLocaleDateString("en-GB", opts);
}

/** Milliseconds from `now` until the next local midnight. */
export function msToMidnight(now = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime();
}

/** How a task ended a past `day`: ticked, carried to the next day, or dropped the next day. */
export function pastStatus(task: PlannerTask, day: string): "done" | "carried" | "dropped" {
  if (task.done) return "done";
  return task.dropped_day === addDays(day, 1) ? "dropped" : "carried";
}

/** Whether a past `day` shows the task's drop note: on the day it was first planned and the day before it was dropped. */
export function showsDropNote(task: PlannerTask, day: string): boolean {
  return !!task.drop_note && !!task.dropped_day && (task.first_day === day || task.dropped_day === addDays(day, 1));
}

/** `list` with the item at `from` moved to `to`; the same list if either is out of range. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return list;
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
