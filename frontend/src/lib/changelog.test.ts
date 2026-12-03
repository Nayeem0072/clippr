import { describe, it, expect } from "bun:test";
import { CHANGELOG, groupByDate, formatChangelogDate, type ChangelogEntry } from "./changelog";

const e = (date: string, title: string): ChangelogEntry => ({ date, kind: "new", title, description: "" });

describe("changelog", () => {
  it("groups by date, newest first, keeping order within a day", () => {
    const days = groupByDate([e("2026-01-02", "a"), e("2026-03-01", "b"), e("2026-01-02", "c")]);
    expect(days.map((d) => d.date)).toEqual(["2026-03-01", "2026-01-02"]);
    expect(days[1].entries.map((x) => x.title)).toEqual(["a", "c"]);
  });

  it("handles an empty list", () => {
    expect(groupByDate([])).toEqual([]);
  });

  it("formats dates without time-zone drift", () => {
    expect(formatChangelogDate("2026-12-03")).toBe("3 December 2026");
  });

  it("has valid entries", () => {
    for (const x of CHANGELOG) {
      expect(x.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(x.title.length).toBeGreaterThan(0);
      if (x.link) expect(x.link.to.startsWith("/")).toBe(true);
    }
  });
});
