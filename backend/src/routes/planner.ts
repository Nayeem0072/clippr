import { Hono, type Context } from "hono";
import { requireAuth } from "../middleware/auth.js";
import { pageParams } from "../lib/pagination.js";
import {
  MAX_DROP_NOTE,
  MAX_PLANNER_TASKS,
  MAX_PLANNER_TEXT,
  addTask,
  deleteTask,
  dropTask,
  getTask,
  isDay,
  isLiveOn,
  pastDays,
  reorderTasks,
  setDone,
  tasksOn,
  todayError,
} from "../lib/planner.js";
import type { Variables } from "../types/index.js";

const app = new Hono<{ Variables: Variables }>();
app.use("*", requireAuth);

type Ctx = Context<{ Variables: Variables }>;

const taskId = (c: Ctx) => {
  const id = Number(c.req.param("id"));
  return Number.isInteger(id) && id > 0 ? id : null;
};

/** The task named in the URL if it belongs to the caller and is on today's list, else an error response. */
async function todaysTask(c: Ctx, today: string) {
  const id = taskId(c);
  const task = id === null ? null : await getTask(c.var.user.id, id);
  if (!task) return { error: c.json({ error: "Not found" }, 404) };
  if (!isLiveOn(task, today)) return { error: c.json({ error: "That task is not on today's list" }, 409) };
  return { task };
}

// GET /api/planner?date=YYYY-MM-DD — today's tasks: new ones, carried-over ones and ones done today.
app.get("/", async (c) => {
  const date = c.req.query("date");
  const err = todayError(date);
  if (err) return c.json({ error: err }, 400);
  return c.json({ date, tasks: await tasksOn(c.var.user.id, date!) });
});

// GET /api/planner/days?date=&page=&limit= — the days before today that had tasks, newest first.
app.get("/days", async (c) => {
  const date = c.req.query("date");
  const err = todayError(date);
  if (err) return c.json({ error: err }, 400);
  const p = pageParams((k) => c.req.query(k), { defaultLimit: 14, maxLimit: 60 });
  const { items, meta } = await pastDays(c.var.user.id, date!, p);
  return c.json({ days: items, ...meta });
});

// GET /api/planner/days/:day?date= — the tasks of one past day, as they ended that day.
app.get("/days/:day", async (c) => {
  const date = c.req.query("date");
  const err = todayError(date);
  if (err) return c.json({ error: err }, 400);
  const day = c.req.param("day");
  if (!isDay(day) || day >= date!) return c.json({ error: "day must be a date before today" }, 400);
  return c.json({ day, tasks: await tasksOn(c.var.user.id, day) });
});

// POST /api/planner/tasks { date, text } — add a task to the end of today's list.
app.post("/tasks", async (c) => {
  const body = await c.req.json().catch(() => null);
  const err = todayError(body?.date);
  if (err) return c.json({ error: err }, 400);
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text || text.length > MAX_PLANNER_TEXT) return c.json({ error: `text must be 1–${MAX_PLANNER_TEXT} characters` }, 400);
  const task = await addTask(c.var.user.id, body.date, text);
  if (!task) return c.json({ error: `Today's list is full (${MAX_PLANNER_TASKS} tasks)` }, 400);
  return c.json({ task }, 201);
});

// PATCH /api/planner/tasks/:id { date, done } — tick or untick a task on today's list.
app.patch("/tasks/:id", async (c) => {
  const body = await c.req.json().catch(() => null);
  const err = todayError(body?.date);
  if (err) return c.json({ error: err }, 400);
  if (typeof body.done !== "boolean") return c.json({ error: "done must be true or false" }, 400);
  const found = await todaysTask(c, body.date);
  if (found.error) return found.error;
  await setDone(found.task.id, body.date, body.done);
  return c.json({ ok: true });
});

// DELETE /api/planner/tasks/:id?date= — delete a task added today. Carried-over tasks are dropped instead.
app.delete("/tasks/:id", async (c) => {
  const date = c.req.query("date");
  const err = todayError(date);
  if (err) return c.json({ error: err }, 400);
  const found = await todaysTask(c, date!);
  if (found.error) return found.error;
  if (found.task.first_day < date!) return c.json({ error: "A carried-over task is dropped, not deleted" }, 409);
  await deleteTask(found.task.id);
  return c.json({ ok: true });
});

// POST /api/planner/tasks/:id/drop { date, note? } — take a carried-over task off today's list, with an optional reason.
app.post("/tasks/:id/drop", async (c) => {
  const body = await c.req.json().catch(() => null);
  const err = todayError(body?.date);
  if (err) return c.json({ error: err }, 400);
  if (body.note !== undefined && body.note !== null && typeof body.note !== "string") return c.json({ error: "note must be text" }, 400);
  const note = typeof body.note === "string" ? body.note.trim() : "";
  if (note.length > MAX_DROP_NOTE) return c.json({ error: `note must be at most ${MAX_DROP_NOTE} characters` }, 400);
  const found = await todaysTask(c, body.date);
  if (found.error) return found.error;
  if (found.task.first_day >= body.date) return c.json({ error: "Only a carried-over task is dropped; delete this one" }, 409);
  if (found.task.done_day === body.date) return c.json({ error: "Untick the task before dropping it" }, 409);
  await dropTask(found.task.id, body.date, note || null);
  return c.json({ ok: true });
});

// PUT /api/planner/order { ids } — the order of today's list, top first.
app.put("/order", async (c) => {
  const body = await c.req.json().catch(() => null);
  const ids = body?.ids;
  const valid =
    Array.isArray(ids) &&
    ids.length > 0 &&
    ids.length <= MAX_PLANNER_TASKS &&
    ids.every((id) => Number.isInteger(id) && id > 0) &&
    new Set(ids).size === ids.length;
  if (!valid) return c.json({ error: `ids must be 1–${MAX_PLANNER_TASKS} different task ids` }, 400);
  if (!(await reorderTasks(c.var.user.id, ids))) return c.json({ error: "Not found" }, 404);
  return c.json({ ok: true });
});

export default app;
