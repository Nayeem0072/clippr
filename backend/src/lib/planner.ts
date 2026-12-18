/**
 * Daily planner: each user's own to-do list for the day (table `planner_tasks`).
 *
 * Days are the user's local dates (`YYYY-MM-DD`), sent by the client as `date`. A task is on every
 * day from `first_day` until it is done (`done_day`, included) or dropped (`dropped_day`, excluded),
 * so unchecked tasks carry over to the next day without any job running at midnight. Past days are
 * read-only: only the client's `date` can be changed.
 */

import { db } from "../db/client.js";
import { pagedQuery, type PageMeta, type PageParams } from "./pagination.js";

export const MAX_PLANNER_TASKS = 500;
export const MAX_PLANNER_TEXT = 500;
export const MAX_DROP_NOTE = 500;

export interface PlannerTaskRow {
  id: number;
  user_id: number;
  text: string;
  position: number;
  first_day: string;
  done_day: string | null;
  dropped_day: string | null;
  drop_note: string | null;
}

/** A task as it was on one day. */
export interface PlannerTask {
  id: number;
  text: string;
  done: boolean;
  first_day: string;
  dropped_day: string | null;
  drop_note: string | null;
}

export interface PlannerDay {
  day: string;
  total: number;
  done: number;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

/** Whether `s` is a real calendar date written as `YYYY-MM-DD`. */
export function isDay(s: unknown): s is string {
  if (typeof s !== "string" || !DAY.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * Checks the client's local date: a real date at most one day from the server's UTC date, which
 * covers every time zone. Returns an error message, or null when it is fine.
 */
export function todayError(date: unknown, now = Date.now()): string | null {
  if (!isDay(date)) return "date must be the local date as YYYY-MM-DD";
  const diff = Math.abs(Date.parse(`${date}T00:00:00Z`) - Date.parse(new Date(now).toISOString().slice(0, 10)));
  return diff > DAY_MS ? "date must be the user's local today (within a day of the server's date)" : null;
}

const LIVE_ON = "first_day <= ? AND (done_day IS NULL OR done_day >= ?) AND (dropped_day IS NULL OR dropped_day > ?)";

function toTask(row: PlannerTaskRow, day: string): PlannerTask {
  return {
    id: row.id,
    text: row.text,
    done: row.done_day === day,
    first_day: row.first_day,
    dropped_day: row.dropped_day,
    drop_note: row.drop_note,
  };
}

/** The user's tasks on `day`, in their order. */
export async function tasksOn(userId: number, day: string): Promise<PlannerTask[]> {
  const rows = await db
    .query<PlannerTaskRow, [number, string, string, string]>(
      `SELECT * FROM planner_tasks WHERE user_id = ? AND ${LIVE_ON} ORDER BY position, id`
    )
    .all(userId, day, day, day);
  return rows.map((r) => toTask(r, day));
}

/** One of the user's tasks, or null if there is none with that id. */
export async function getTask(userId: number, id: number): Promise<PlannerTaskRow | null> {
  return (
    (await db.query<PlannerTaskRow, [number, number]>("SELECT * FROM planner_tasks WHERE id = ? AND user_id = ?").get(id, userId)) ??
    null
  );
}

/** Whether the task is on the list for `day`. */
export function isLiveOn(t: PlannerTaskRow, day: string): boolean {
  return t.first_day <= day && (t.done_day === null || t.done_day >= day) && (t.dropped_day === null || t.dropped_day > day);
}

/** Adds a task to the end of the user's list for `day`; null when the list is full. */
export async function addTask(userId: number, day: string, text: string): Promise<PlannerTask | null> {
  return db.transaction(async () => {
    const live = await db
      .query<{ n: number }, [number, string, string, string]>(`SELECT COUNT(*) AS n FROM planner_tasks WHERE user_id = ? AND ${LIVE_ON}`)
      .get(userId, day, day, day);
    if (live!.n >= MAX_PLANNER_TASKS) return null;
    const row = await db
      .query<PlannerTaskRow, [number, string, number, string]>(
        `INSERT INTO planner_tasks (user_id, text, position, first_day)
         VALUES (?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM planner_tasks WHERE user_id = ?), ?)
         RETURNING *`
      )
      .get(userId, text, userId, day);
    return toTask(row!, day);
  });
}

export async function setDone(id: number, day: string, done: boolean): Promise<void> {
  await db.query("UPDATE planner_tasks SET done_day = ? WHERE id = ?").run(done ? day : null, id);
}

export async function dropTask(id: number, day: string, note: string | null): Promise<void> {
  await db.query("UPDATE planner_tasks SET dropped_day = ?, done_day = NULL, drop_note = ? WHERE id = ?").run(day, note, id);
}

export async function deleteTask(id: number): Promise<void> {
  await db.query("DELETE FROM planner_tasks WHERE id = ?").run(id);
}

/** Gives the user's tasks `ids` that order. False if any id is not one of theirs. */
export async function reorderTasks(userId: number, ids: number[]): Promise<boolean> {
  return db.transaction(async () => {
    const placeholders = ids.map(() => "?").join(",");
    const owned = await db
      .query<{ n: number }, number[]>(`SELECT COUNT(*) AS n FROM planner_tasks WHERE user_id = ? AND id IN (${placeholders})`)
      .get(userId, ...ids);
    if (owned!.n !== ids.length) return false;
    for (const [i, id] of ids.entries()) {
      await db.query("UPDATE planner_tasks SET position = ? WHERE id = ?").run(i, id);
    }
    return true;
  });
}

/**
 * One page of the days before `today` that had tasks, newest first, with how many were done.
 * Each task is walked over its own days only (first day to the day it was done, dropped or yesterday).
 */
export async function pastDays(userId: number, today: string, p: PageParams): Promise<{ items: PlannerDay[]; meta: PageMeta }> {
  const sql = `
    WITH RECURSIVE span(day, last, done_day) AS (
      SELECT first_day,
             MIN(COALESCE(done_day, '9999-12-31'), COALESCE(date(dropped_day, '-1 day'), '9999-12-31'), date(?, '-1 day')),
             done_day
      FROM planner_tasks WHERE user_id = ? AND first_day < ?
      UNION ALL
      SELECT date(day, '+1 day'), last, done_day FROM span WHERE day < last
    )
    SELECT day, COUNT(*) AS total, COALESCE(SUM(done_day = day), 0) AS done
    FROM span
    WHERE day <= last
    GROUP BY day
    ORDER BY day DESC`;
  return pagedQuery<PlannerDay>(sql, [today, userId, today], p);
}
