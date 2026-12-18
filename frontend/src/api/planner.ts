import { apiFetch } from "./client";
import { withPage, type PageMeta } from "./paging";

/** A Daily Planner task as it was on one day. Days are local dates, `YYYY-MM-DD`. */
export interface PlannerTask {
  id: number;
  text: string;
  /** Ticked on the day asked for. */
  done: boolean;
  /** The day the task was added; before today means it was carried over. */
  first_day: string;
  dropped_day: string | null;
  drop_note: string | null;
}

export interface PlannerDay {
  day: string;
  total: number;
  done: number;
}

const json = (body: unknown) => JSON.stringify(body);

export const plannerApi = {
  today: (date: string) => apiFetch<{ date: string; tasks: PlannerTask[] }>(`/api/planner?date=${date}`),
  add: (date: string, text: string) =>
    apiFetch<{ task: PlannerTask }>("/api/planner/tasks", { method: "POST", body: json({ date, text }) }),
  setDone: (date: string, id: number, done: boolean) =>
    apiFetch<{ ok: true }>(`/api/planner/tasks/${id}`, { method: "PATCH", body: json({ date, done }) }),
  remove: (date: string, id: number) => apiFetch<{ ok: true }>(`/api/planner/tasks/${id}?date=${date}`, { method: "DELETE" }),
  drop: (date: string, id: number, note: string) =>
    apiFetch<{ ok: true }>(`/api/planner/tasks/${id}/drop`, { method: "POST", body: json({ date, note }) }),
  reorder: (ids: number[]) => apiFetch<{ ok: true }>("/api/planner/order", { method: "PUT", body: json({ ids }) }),
  days: (date: string, page: number, limit = 14) =>
    apiFetch<{ days: PlannerDay[] } & PageMeta>(withPage(`/api/planner/days?date=${date}`, page, limit)),
  day: (date: string, day: string) => apiFetch<{ day: string; tasks: PlannerTask[] }>(`/api/planner/days/${day}?date=${date}`),
};
