import { describe, it, expect } from "bun:test";
import { HALF_LIFE_S, MAX_PIN_S, WEIGHTS, WINDOW_S, scoreEvents, validPinExpiry, dayCounts, STRIP_DAYS } from "./focus.js";

const NOW = 1_800_000_000;

describe("scoreEvents", () => {
  it("weights fresh events by kind", () => {
    const s = scoreEvents(
      [
        { doc_id: 1, kind: "view", at: NOW },
        { doc_id: 2, kind: "edit", at: NOW },
        { doc_id: 3, kind: "mention", at: NOW },
      ],
      NOW
    );
    expect(s.get(1)).toBe(WEIGHTS.view);
    expect(s.get(2)).toBe(WEIGHTS.edit);
    expect(s.get(3)).toBe(WEIGHTS.mention);
  });

  it("halves an event's weight every half-life", () => {
    const s = scoreEvents([{ doc_id: 1, kind: "edit", at: NOW - HALF_LIFE_S }], NOW);
    expect(s.get(1)).toBeCloseTo(WEIGHTS.edit / 2, 6);
    const s2 = scoreEvents([{ doc_id: 1, kind: "edit", at: NOW - 2 * HALF_LIFE_S }], NOW);
    expect(s2.get(1)).toBeCloseTo(WEIGHTS.edit / 4, 6);
  });

  it("sums events per paste, so frequent use outranks a single old edit", () => {
    const s = scoreEvents(
      [
        { doc_id: 1, kind: "edit", at: NOW - 7 * 86400 },
        { doc_id: 2, kind: "view", at: NOW - 3600 },
        { doc_id: 2, kind: "view", at: NOW - 86400 },
      ],
      NOW
    );
    expect(s.get(2)!).toBeGreaterThan(s.get(1)!);
  });

  it("ignores events older than the window", () => {
    const s = scoreEvents([{ doc_id: 1, kind: "mention", at: NOW - WINDOW_S - 1 }], NOW);
    expect(s.has(1)).toBe(false);
  });

  it("treats future timestamps (clock skew) as now", () => {
    const s = scoreEvents([{ doc_id: 1, kind: "view", at: NOW + 60 }], NOW);
    expect(s.get(1)).toBe(WEIGHTS.view);
  });
});

describe("validPinExpiry", () => {
  it("accepts null (no expiry) and future times within a year", () => {
    expect(validPinExpiry(null, NOW)).toEqual({ ok: true, expires_at: null });
    expect(validPinExpiry(NOW + 3600, NOW)).toEqual({ ok: true, expires_at: NOW + 3600 });
    expect(validPinExpiry(NOW + MAX_PIN_S, NOW).ok).toBe(true);
  });

  it("rejects past, too-distant and non-integer times", () => {
    expect(validPinExpiry(NOW, NOW).ok).toBe(false);
    expect(validPinExpiry(NOW - 10, NOW).ok).toBe(false);
    expect(validPinExpiry(NOW + MAX_PIN_S + 1, NOW).ok).toBe(false);
    expect(validPinExpiry(NOW + 0.5, NOW).ok).toBe(false);
    expect(validPinExpiry("tomorrow", NOW).ok).toBe(false);
  });
});

describe("dayCounts", () => {
  const now = 1_000_000_000;
  const at = (daysAgo: number, hours = 0) => now - daysAgo * 86400 - hours * 3600;

  it("counts the user's and everyone else's events per day, oldest first, today last", () => {
    const d = dayCounts(
      [
        { by: null, kind: "edit", at: at(0, 1) },
        { by: null, kind: "view", at: at(0, 23) },
        { by: "rahim", kind: "comment", at: at(1, 2) },
        { by: "claude", kind: "reply", at: at(1, 3) },
        { by: null, kind: "view", at: at(20, 5) },
      ],
      now
    );
    expect(d.you).toHaveLength(STRIP_DAYS);
    expect(d.team).toHaveLength(STRIP_DAYS);
    expect(d.you[STRIP_DAYS - 1]).toBe(2);
    expect(d.team[STRIP_DAYS - 2]).toBe(2);
    expect(d.you[0]).toBe(1);
    expect(d.you.reduce((a, b) => a + b, 0)).toBe(3);
  });

  it("drops events older than the strip and counts future ones (clock skew) as today", () => {
    const d = dayCounts([{ by: null, kind: "view", at: at(21) }, { by: "kim", kind: "edit", at: now + 60 }], now);
    expect(d.you.every((n) => n === 0)).toBe(true);
    expect(d.team[STRIP_DAYS - 1]).toBe(1);
  });

  it("is all zeros with no events", () => {
    expect(dayCounts([], now)).toEqual({ you: new Array(21).fill(0), team: new Array(21).fill(0) });
  });
});
