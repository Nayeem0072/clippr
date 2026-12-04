import { describe, it, expect } from "bun:test";
import { HALF_LIFE_S, MAX_PIN_S, WEIGHTS, WINDOW_S, scoreEvents, validPinExpiry } from "./focus.js";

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
