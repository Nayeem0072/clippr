import { describe, it, expect } from "bun:test";
import { SEEN_EVERY_MS, activityLine, barShade, focusReason, stripBars, stripSummary, heatLevel, seenDue, isFading, itemsForView, matchesFilter, parseView, pinExpiry, pinLabel } from "./focus";
import type { FocusItem } from "../api/focus";
import type { FocusReasons } from "../api/focus";

const base: FocusReasons = { views_7d: 0, last_seen_at: null, last_other: null, new_comments: 0, updated_since_seen: false };
const NOW_S = 1_800_000_000;

describe("pinExpiry", () => {
  const now = new Date(2026, 11, 4, 15, 30); // Fri Dec 4, 15:30 local

  it("ends 'today' at local midnight", () => {
    const end = new Date(pinExpiry("today", now)! * 1000);
    expect([end.getDate(), end.getHours(), end.getMinutes()]).toEqual([5, 0, 0]);
  });

  it("makes 'week' last 7 days and 'forever' never expire", () => {
    expect(pinExpiry("week", now)).toBe(Math.floor(now.getTime() / 1000) + 7 * 86400);
    expect(pinExpiry("forever", now)).toBeNull();
  });
});

describe("pinLabel", () => {
  const now = new Date(2026, 11, 4, 15, 30);
  it("describes each kind of pin", () => {
    expect(pinLabel(null, now)).toBe("Pinned");
    expect(pinLabel(pinExpiry("today", now), now)).toBe("Pinned today");
    expect(pinLabel(Math.floor(new Date(2026, 11, 7, 12).getTime() / 1000), now)).toBe("Pinned until Mon");
    expect(pinLabel(pinExpiry("week", now), now)).toBe("Pinned until Dec 11");
  });
});

describe("focusReason", () => {
  it("lists views, teammate activity and new comments", () => {
    const r = focusReason(
      { ...base, views_7d: 6, last_other: { handle: "rahim", display_name: null, kind: "edit", at: NOW_S - 7200 }, new_comments: 1 },
      NOW_S
    );
    expect(r).toBe("opened 6× this week · @rahim edited 2h ago · 1 new comment");
  });

  it("falls back to when the user was last there", () => {
    expect(focusReason({ ...base, views_7d: 1, last_seen_at: NOW_S - 3 * 86400 }, NOW_S)).toBe("you were here 3d ago");
    expect(focusReason(base, NOW_S)).toBe("");
  });

  it("pluralises comments", () => {
    expect(focusReason({ ...base, new_comments: 3 }, NOW_S)).toBe("3 new comments");
  });
});

const item = (over: Partial<FocusItem>): FocusItem => ({
  slug: "s", title: "T", language: "bash", privacy: "private", owner_handle: "me", owner_display: null,
  updated_at: NOW_S, score: 1, pin: null, reasons: base, activity: { events: [], total: 0, days: { you: [], team: [] } }, ...over,
});

describe("heatLevel / isFading", () => {
  it("maps scores to 0–5 bars", () => {
    expect([0, 0.4, 0.5, 1, 1.5, 3, 4.9, 5, 8, 20].map(heatLevel)).toEqual([0, 0, 1, 1, 2, 3, 3, 4, 5, 5]);
  });
  it("only unpinned pastes with no bars are fading", () => {
    expect(isFading(item({ score: 0.2 }))).toBe(true);
    expect(isFading(item({ score: 0.2, pin: { pinned_at: 0, expires_at: null } }))).toBe(false);
    expect(isFading(item({ score: 2 }))).toBe(false);
  });
});

describe("tabs", () => {
  const pinned = item({ slug: "p", pin: { pinned_at: 0, expires_at: null } });
  const team = item({ slug: "t", reasons: { ...base, last_other: { handle: "rahim", display_name: null, kind: "edit", at: NOW_S } } });
  const plain = item({ slug: "x" });
  it("picks each tab's items in rank order", () => {
    const all = [pinned, team, plain];
    expect(itemsForView(all, "focus").map((i) => i.slug)).toEqual(["p", "t", "x"]);
    expect(itemsForView(all, "team").map((i) => i.slug)).toEqual(["t"]);
  });
  it("parses the view from the URL, defaulting to focus", () => {
    expect(parseView("team")).toBe("team");
    expect(parseView("all")).toBe("focus"); // moved to the Library
    expect(parseView("pinned")).toBe("focus"); // pins lead the Focus tab
    expect(parseView(null)).toBe("focus");
    expect(parseView("nope")).toBe("focus");
  });
  it("filters by title or language", () => {
    expect(matchesFilter({ title: "Deploy script", language: "bash" }, "DEPLOY")).toBe(true);
    expect(matchesFilter({ title: "Deploy script", language: "bash" }, "bash")).toBe(true);
    expect(matchesFilter({ title: "Deploy script", language: "bash" }, "nginx")).toBe(false);
    expect(matchesFilter({ title: "x", language: "y" }, "  ")).toBe(true);
  });
});

describe("seenDue", () => {
  it("reports the first interaction, then at most once per 30 minutes", () => {
    expect(seenDue(null, 1000)).toBe(true);
    expect(seenDue(1000, 1000 + SEEN_EVERY_MS - 1)).toBe(false);
    expect(seenDue(1000, 1000 + SEEN_EVERY_MS)).toBe(true);
  });
});

describe("activityLine", () => {
  it("says who did what, and when", () => {
    expect(activityLine({ by: null, kind: "edit", at: NOW_S - 7200 }, NOW_S)).toBe("You edited it · 2h ago");
    expect(activityLine({ by: null, kind: "view", at: NOW_S - 3 * 86400 }, NOW_S)).toBe("You opened it · 3d ago");
    expect(activityLine({ by: "rahim", kind: "comment", at: NOW_S - 300 }, NOW_S)).toBe("@rahim commented · 5m ago");
    expect(activityLine({ by: "rahim", kind: "mention", at: NOW_S - 30 }, NOW_S)).toBe("@rahim mentioned you · just now");
    expect(activityLine({ by: "claude", kind: "reply", at: NOW_S - 600 }, NOW_S)).toBe("Claude replied to you · 10m ago");
  });
});

describe("activity strip", () => {
  const days = (you: Record<number, number>, team: Record<number, number> = {}) => ({
    you: Array.from({ length: 21 }, (_, i) => you[i] ?? 0),
    team: Array.from({ length: 21 }, (_, i) => team[i] ?? 0),
  });

  it("one bar per day on desktop, the last one today", () => {
    const bars = stripBars(days({ 0: 1, 20: 4 }, { 19: 2 }), 21);
    expect(bars).toHaveLength(21);
    expect(bars[0]).toEqual({ you: 1, team: 0, today: false });
    expect(bars[19]).toEqual({ you: 0, team: 2, today: false });
    expect(bars[20]).toEqual({ you: 4, team: 0, today: true });
  });

  it("7 bars of 3 days each on phones", () => {
    const bars = stripBars(days({ 0: 1, 1: 1, 2: 1, 18: 2, 20: 1 }, { 3: 1 }), 7);
    expect(bars.map((b) => b.you)).toEqual([3, 0, 0, 0, 0, 0, 3]);
    expect(bars.map((b) => b.team)).toEqual([0, 1, 0, 0, 0, 0, 0]);
    expect(bars.map((b) => b.today)).toEqual([false, false, false, false, false, false, true]);
  });

  it("shades by your events, capped at 3", () => {
    expect([0, 1, 2, 3, 9].map(barShade)).toEqual([0, 1, 2, 3, 3]);
  });

  it("summarises the busiest day and active days; ties go to the most recent", () => {
    expect(stripSummary(days({}))).toBeNull();
    expect(stripSummary(days({ 20: 2 }))).toBe("Busiest day: today · active 1 of 21 days");
    expect(stripSummary(days({ 5: 3, 19: 1 }, { 19: 2 }))).toBe("Busiest day: yesterday · active 2 of 21 days");
    expect(stripSummary(days({ 5: 3, 10: 3 }))).toBe("Busiest day: 10 days ago · active 2 of 21 days");
  });
});
