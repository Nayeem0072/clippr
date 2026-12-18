/**
 * Integration tests for the daily planner (/api/planner) through the real app.
 */
import { describe, it, expect } from "bun:test";
import { db } from "../db/client.js";
import { call, signup, type Json } from "../test/helpers.js";
import { isDay, todayError } from "../lib/planner.js";

type User = Awaited<ReturnType<typeof signup>>;

const dayOffset = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const today = dayOffset(0);
const yesterday = dayOffset(-1);

const add = async (u: User, text: string, date = today) => {
  const r = await call("POST", "/api/planner/tasks", { date, text }, u.token);
  expect(r.status).toBe(201);
  return r.data.task as Json;
};
const list = async (u: User, date = today) => {
  const r = await call("GET", `/api/planner?date=${date}`, undefined, u.token);
  expect(r.status).toBe(200);
  return r.data.tasks as Json[];
};
const texts = (tasks: Json[]) => tasks.map((t) => t.text);
const tick = (u: User, id: number, done = true, date = today) => call("PATCH", `/api/planner/tasks/${id}`, { date, done }, u.token);
const day = async (u: User, d: string) => {
  const r = await call("GET", `/api/planner/days/${d}?date=${today}`, undefined, u.token);
  expect(r.status).toBe(200);
  return r.data.tasks as Json[];
};

/** A task written straight to the DB, for days the API won't accept as today. */
async function seed(u: User, text: string, first: string, more: { done?: string; dropped?: string; position?: number } = {}) {
  await db
    .query("INSERT INTO planner_tasks (user_id, text, position, first_day, done_day, dropped_day) VALUES (?, ?, ?, ?, ?, ?)")
    .run(u.user.id, text, more.position ?? 0, first, more.done ?? null, more.dropped ?? null);
}

describe("planner: dates", () => {
  it("accepts only real dates within a day of the server's", () => {
    expect(isDay("2026-02-28")).toBe(true);
    expect(isDay("2026-02-30")).toBe(false);
    expect(isDay("2026-2-3")).toBe(false);
    expect(todayError(today)).toBeNull();
    expect(todayError(dayOffset(1))).toBeNull();
    expect(todayError(dayOffset(-1))).toBeNull();
    expect(todayError(dayOffset(2))).not.toBeNull();
    expect(todayError(dayOffset(-2))).not.toBeNull();
    expect(todayError(undefined)).not.toBeNull();
  });

  it("rejects requests without a valid date", async () => {
    const u = await signup("pld");
    expect((await call("GET", "/api/planner", undefined, u.token)).status).toBe(400);
    expect((await call("GET", "/api/planner?date=2020-01-01", undefined, u.token)).status).toBe(400);
    expect((await call("GET", "/api/planner?date=nope", undefined, u.token)).status).toBe(400);
    expect((await call("POST", "/api/planner/tasks", { text: "x" }, u.token)).status).toBe(400);
    expect((await call("GET", "/api/planner/days", undefined, u.token)).status).toBe(400);
  });
});

describe("planner: today's list", () => {
  it("needs a signed-in user", async () => {
    expect((await call("GET", `/api/planner?date=${today}`)).status).toBe(401);
    expect((await call("POST", "/api/planner/tasks", { date: today, text: "x" })).status).toBe(401);
  });

  it("starts empty, adds tasks at the end and ticks and unticks them", async () => {
    const u = await signup("pla");
    expect(await list(u)).toEqual([]);
    const a = await add(u, "  Write spec  ");
    expect(a).toMatchObject({ text: "Write spec", done: false, first_day: today, dropped_day: null });
    const b = await add(u, "Review PR");
    expect(texts(await list(u))).toEqual(["Write spec", "Review PR"]);

    expect((await tick(u, b.id)).status).toBe(200);
    expect((await list(u)).find((t) => t.id === b.id)!.done).toBe(true);
    expect((await tick(u, b.id, false)).status).toBe(200);
    expect((await list(u)).find((t) => t.id === b.id)!.done).toBe(false);
  });

  it("rejects empty, too long and non-text tasks and a bad done", async () => {
    const u = await signup("plv");
    for (const text of ["", "   ", "x".repeat(501), 5]) {
      expect((await call("POST", "/api/planner/tasks", { date: today, text }, u.token)).status).toBe(400);
    }
    const t = await add(u, "ok");
    expect((await call("PATCH", `/api/planner/tasks/${t.id}`, { date: today, done: "yes" }, u.token)).status).toBe(400);
    expect((await call("PATCH", "/api/planner/tasks/abc", { date: today, done: true }, u.token)).status).toBe(404);
  });

  it("refuses a task past the limit of tasks on today's list", async () => {
    const u = await signup("plf");
    for (let i = 0; i < 500; i++) await seed(u, `t${i}`, today, { position: i });
    const r = await call("POST", "/api/planner/tasks", { date: today, text: "one more" }, u.token);
    expect(r.status).toBe(400);
  });

  it("reorders today's list", async () => {
    const u = await signup("plo");
    const a = await add(u, "A");
    const b = await add(u, "B");
    const c = await add(u, "C");
    expect((await call("PUT", "/api/planner/order", { ids: [c.id, a.id, b.id] }, u.token)).status).toBe(200);
    expect(texts(await list(u))).toEqual(["C", "A", "B"]);
    await add(u, "D");
    expect(texts(await list(u))).toEqual(["C", "A", "B", "D"]);
    for (const ids of [[], [a.id, a.id], ["x"], undefined]) {
      expect((await call("PUT", "/api/planner/order", { ids }, u.token)).status).toBe(400);
    }
  });

  it("deletes a task added today", async () => {
    const u = await signup("pldel");
    const t = await add(u, "Gone soon");
    expect((await call("DELETE", `/api/planner/tasks/${t.id}?date=${today}`, undefined, u.token)).status).toBe(200);
    expect(await list(u)).toEqual([]);
    expect((await call("DELETE", `/api/planner/tasks/${t.id}?date=${today}`, undefined, u.token)).status).toBe(404);
  });
});

describe("planner: carrying over", () => {
  it("carries unchecked tasks to the next day and leaves done ones behind", async () => {
    const u = await signup("plc");
    const open = await add(u, "Still open", yesterday);
    const done = await add(u, "Finished", yesterday);
    expect((await tick(u, done.id, true, yesterday)).status).toBe(200);

    const now = await list(u);
    expect(texts(now)).toEqual(["Still open"]);
    expect(now[0]).toMatchObject({ id: open.id, done: false, first_day: yesterday });
  });

  it("keeps the first day of a task carried over several days, and a task done today stays today", async () => {
    const u = await signup("plk");
    await seed(u, "Old one", dayOffset(-3));
    const [t] = await list(u);
    expect(t.first_day).toBe(dayOffset(-3));
    expect((await tick(u, t.id)).status).toBe(200);
    expect(await list(u)).toEqual([{ ...t, done: true }]);
    expect(await list(u, dayOffset(1))).toEqual([]);
  });

  it("drops a carried-over task with a note, which shows on the past days", async () => {
    const u = await signup("plp");
    const t = await add(u, "Review PR", yesterday);
    const r = await call("POST", `/api/planner/tasks/${t.id}/drop`, { date: today, note: " Done elsewhere " }, u.token);
    expect(r.status).toBe(200);
    expect(await list(u)).toEqual([]);
    const past = await day(u, yesterday);
    expect(past).toEqual([{ id: t.id, text: "Review PR", done: false, first_day: yesterday, dropped_day: today, drop_note: "Done elsewhere" }]);
  });

  it("drops without a note, and only drops carried-over tasks", async () => {
    const u = await signup("plq");
    const old = await add(u, "Old", yesterday);
    const fresh = await add(u, "Fresh");
    expect((await call("DELETE", `/api/planner/tasks/${old.id}?date=${today}`, undefined, u.token)).status).toBe(409);
    expect((await call("POST", `/api/planner/tasks/${fresh.id}/drop`, { date: today }, u.token)).status).toBe(409);
    expect((await call("POST", `/api/planner/tasks/${old.id}/drop`, { date: today, note: "x".repeat(501) }, u.token)).status).toBe(400);
    expect((await call("POST", `/api/planner/tasks/${old.id}/drop`, { date: today, note: 3 }, u.token)).status).toBe(400);
    expect((await call("POST", `/api/planner/tasks/${old.id}/drop`, { date: today }, u.token)).status).toBe(200);
    expect((await day(u, yesterday))[0].drop_note).toBeNull();
    expect((await call("POST", `/api/planner/tasks/${old.id}/drop`, { date: today }, u.token)).status).toBe(409);
  });

  it("won't drop a task ticked today, so the day keeps it as done", async () => {
    const u = await signup("plt");
    const t = await add(u, "Finished late", yesterday);
    expect((await tick(u, t.id)).status).toBe(200);
    expect((await call("POST", `/api/planner/tasks/${t.id}/drop`, { date: today }, u.token)).status).toBe(409);
    expect((await list(u))[0]).toMatchObject({ id: t.id, done: true, dropped_day: null });
  });

  it("won't tick a task that is no longer on today's list", async () => {
    const u = await signup("plr");
    await seed(u, "Done long ago", dayOffset(-3), { done: dayOffset(-2) });
    const [t] = await day(u, dayOffset(-3));
    expect((await tick(u, t.id)).status).toBe(409);
  });
});

describe("planner: previous days", () => {
  it("lists past days newest first with done counts, and each day's tasks as they ended", async () => {
    const u = await signup("plh");
    await seed(u, "Ship tabs", dayOffset(-3), { done: dayOffset(-3) });
    await seed(u, "Review PR", dayOffset(-3), { done: dayOffset(-1), position: 1 });
    await seed(u, "Plan sprint", dayOffset(-2), { done: dayOffset(-2), position: 2 });
    await add(u, "Today only");

    const r = await call("GET", `/api/planner/days?date=${today}`, undefined, u.token);
    expect(r.status).toBe(200);
    expect(r.data.days).toEqual([
      { day: dayOffset(-1), total: 1, done: 1 },
      { day: dayOffset(-2), total: 2, done: 1 },
      { day: dayOffset(-3), total: 2, done: 1 },
    ]);
    expect(r.data).toMatchObject({ page: 1, total: 3, has_more: false });

    const d2 = await day(u, dayOffset(-2));
    expect(d2.map((t) => [t.text, t.done])).toEqual([
      ["Review PR", false],
      ["Plan sprint", true],
    ]);
  });

  it("skips days with no tasks and pages the list", async () => {
    const u = await signup("plg");
    await seed(u, "a", dayOffset(-6), { done: dayOffset(-6) });
    await seed(u, "b", dayOffset(-4), { done: dayOffset(-4) });
    await seed(u, "c", dayOffset(-2), { done: dayOffset(-2) });

    const p1 = await call("GET", `/api/planner/days?date=${today}&limit=2`, undefined, u.token);
    expect(p1.data.days.map((d: Json) => d.day)).toEqual([dayOffset(-2), dayOffset(-4)]);
    expect(p1.data).toMatchObject({ total: 3, has_more: true });
    const p2 = await call("GET", `/api/planner/days?date=${today}&limit=2&page=2`, undefined, u.token);
    expect(p2.data.days.map((d: Json) => d.day)).toEqual([dayOffset(-6)]);
    expect(p2.data.has_more).toBe(false);
  });

  it("is empty for a new user and refuses today or later as a past day", async () => {
    const u = await signup("ple");
    const r = await call("GET", `/api/planner/days?date=${today}`, undefined, u.token);
    expect(r.data).toMatchObject({ days: [], total: 0, has_more: false });
    expect(await day(u, yesterday)).toEqual([]);
    expect((await call("GET", `/api/planner/days/${today}?date=${today}`, undefined, u.token)).status).toBe(400);
    expect((await call("GET", `/api/planner/days/garbage?date=${today}`, undefined, u.token)).status).toBe(400);
  });
});

describe("planner: access control", () => {
  it("keeps each user's planner to themselves", async () => {
    const alice = await signup("plx");
    const bob = await signup("ply");
    const t = await add(alice, "Alice's task");
    const old = await add(alice, "Alice's old task", yesterday);

    expect(await list(bob)).toEqual([]);
    const days = await call("GET", `/api/planner/days?date=${today}`, undefined, bob.token);
    expect(days.data.days).toEqual([]);
    expect(await day(bob, yesterday)).toEqual([]);

    expect((await tick(bob, t.id)).status).toBe(404);
    expect((await call("DELETE", `/api/planner/tasks/${t.id}?date=${today}`, undefined, bob.token)).status).toBe(404);
    expect((await call("POST", `/api/planner/tasks/${old.id}/drop`, { date: today }, bob.token)).status).toBe(404);
    expect((await call("PUT", "/api/planner/order", { ids: [t.id] }, bob.token)).status).toBe(404);

    expect(texts(await list(alice))).toEqual(["Alice's task", "Alice's old task"]);
    expect((await list(alice)).every((x) => !x.done)).toBe(true);
  });
});
