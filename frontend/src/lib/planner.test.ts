import { describe, it, expect } from "bun:test";
import { addDays, formatDay, localDay, moveItem, msToMidnight, pastStatus, showsDropNote } from "./planner";
import type { PlannerTask } from "../api/planner";

const task = (t: Partial<PlannerTask>): PlannerTask => ({
  id: 1, text: "x", done: false, first_day: "2026-12-17", dropped_day: null, drop_note: null, ...t,
});

describe("planner dates", () => {
  it("writes local dates and moves across months and years", () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("formats days", () => {
    expect(formatDay("2026-12-18")).toBe("Fri 18 Dec");
    expect(formatDay("2026-12-18", "long")).toBe("Friday 18 December");
  });

  it("counts down to the next local midnight", () => {
    expect(msToMidnight(new Date(2026, 11, 18, 23, 59, 0))).toBe(60_000);
  });
});

describe("planner past days", () => {
  it("says how a task ended a day", () => {
    expect(pastStatus(task({ done: true }), "2026-12-17")).toBe("done");
    expect(pastStatus(task({}), "2026-12-17")).toBe("carried");
    expect(pastStatus(task({ dropped_day: "2026-12-18" }), "2026-12-17")).toBe("dropped");
    expect(pastStatus(task({ dropped_day: "2026-12-19" }), "2026-12-17")).toBe("carried");
  });

  it("shows the drop note on the first day and the last day only", () => {
    const t = task({ dropped_day: "2026-12-20", drop_note: "Blocked" });
    expect(showsDropNote(t, "2026-12-17")).toBe(true);
    expect(showsDropNote(t, "2026-12-18")).toBe(false);
    expect(showsDropNote(t, "2026-12-19")).toBe(true);
    expect(showsDropNote({ ...t, drop_note: null }, "2026-12-17")).toBe(false);
  });
});

describe("moveItem", () => {
  it("moves within range and ignores moves past either end", () => {
    expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    const same = ["a", "b"];
    expect(moveItem(same, 0, -1)).toBe(same);
    expect(moveItem(same, 1, 2)).toBe(same);
  });
});
