import { describe, it, expect } from "bun:test";
import { BOARD_MAX, BOARD_MAX_MOBILE, boardItems, boardWeights, tileTier, titleLines, treemap, type Rect } from "./focusBoard";
import type { FocusItem } from "../api/focus";

const item = (score: number, pinned = false): FocusItem =>
  ({ slug: `s${score}`, title: "T", language: "markdown", score, pin: pinned ? { pinned_at: 1, expires_at: null } : null } as FocusItem);

const area = (r: Rect) => r.w * r.h;

describe("treemap", () => {
  const box = { x: 0, y: 0, w: 1000, h: 600 };

  it("gives each weight its share of the area and fills the box exactly", () => {
    const weights = [10, 7, 5, 4, 3, 2, 1];
    const rects = treemap(weights, box);
    const total = weights.reduce((a, b) => a + b, 0);
    rects.forEach((r, i) => expect(area(r)).toBeCloseTo((weights[i] / total) * 600_000, 3));
    expect(rects.reduce((s, r) => s + area(r), 0)).toBeCloseTo(600_000, 3);
  });

  it("keeps every tile inside the box without overlaps", () => {
    const rects = treemap([5, 9, 1, 3, 3, 7, 2, 2, 1], box);
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(-1e-9);
      expect(r.y).toBeGreaterThanOrEqual(-1e-9);
      expect(r.x + r.w).toBeLessThanOrEqual(1000 + 1e-6);
      expect(r.y + r.h).toBeLessThanOrEqual(600 + 1e-6);
    }
    for (let a = 0; a < rects.length; a++)
      for (let b = a + 1; b < rects.length; b++) {
        const p = rects[a], q = rects[b];
        const overlapW = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x);
        const overlapH = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y);
        expect(overlapW <= 1e-6 || overlapH <= 1e-6).toBe(true);
      }
  });

  it("returns results in the order the weights came in", () => {
    const rects = treemap([1, 10], box);
    expect(area(rects[1])).toBeGreaterThan(area(rects[0]));
  });

  it("gives one item the whole box, and empty boxes for no size", () => {
    expect(treemap([3], box)).toEqual([box]);
    expect(treemap([], box)).toEqual([]);
    expect(treemap([1, 2], { x: 0, y: 0, w: 0, h: 600 }).every((r) => area(r) === 0)).toBe(true);
  });
});

describe("boardItems", () => {
  it("leaves out fading pastes but keeps pinned quiet ones", () => {
    const busy = item(4), quiet = item(0.1), pinnedQuiet = item(0.1, true);
    expect(boardItems([busy, quiet, pinnedQuiet])).toEqual([busy, pinnedQuiet]);
  });

  it(`shows at most ${BOARD_MAX}`, () => {
    expect(boardItems(Array.from({ length: 30 }, (_, i) => item(30 - i)))).toHaveLength(BOARD_MAX);
  });

  it(`shows at most ${BOARD_MAX_MOBILE} when asked to (phones)`, () => {
    expect(boardItems(Array.from({ length: 30 }, (_, i) => item(30 - i)), BOARD_MAX_MOBILE)).toHaveLength(BOARD_MAX_MOBILE);
  });
});

describe("boardWeights", () => {
  it("uses the score, with a floor for pins and for tiny tiles", () => {
    expect(boardWeights([item(10), item(5), item(0.5, true), item(0.1)])).toEqual([10, 5, 2.5, 0.3]);
  });

  it("takes a bigger floor so phone tiles aren't slivers", () => {
    expect(boardWeights([item(10), item(0.1)], 0.12)).toEqual([10, 1.2]);
  });
});

describe("tileTier", () => {
  it("shows less as the tile gets smaller", () => {
    expect(tileTier({ x: 0, y: 0, w: 450, h: 340 })).toBe("large");
    expect(tileTier({ x: 0, y: 0, w: 250, h: 290 })).toBe("medium");
    expect(tileTier({ x: 0, y: 0, w: 160, h: 165 })).toBe("line");
    expect(tileTier({ x: 0, y: 0, w: 90, h: 125 })).toBe("title");
  });

  it("doesn't call a long thin strip large", () => {
    expect(tileTier({ x: 0, y: 0, w: 1000, h: 100 })).toBe("title");
  });
});

describe("titleLines", () => {
  it("clamps a short title tile to the lines that fit, never cutting one in half", () => {
    expect(titleLines("title", 95)).toBe(2);
    expect(titleLines("title", 60)).toBe(1);
    expect(titleLines("title", 200)).toBe(3);
  });

  it("leaves room for the preview and meta in bigger tiers", () => {
    expect(titleLines("line", 130)).toBe(1);
    expect(titleLines("line", 200)).toBe(2);
    expect(titleLines("medium", 300)).toBe(2);
    expect(titleLines("large", 400, true)).toBe(2);
  });
});
