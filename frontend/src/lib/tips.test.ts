import { describe, expect, test } from "bun:test";
import { TIPS, TIP_GAP_MS, editorTips, pickTip, placeTip, type TipContext } from "./tips";

const tip = (id: string) => TIPS.find((t) => t.id === id)!;
const ctx = (over: Partial<TipContext> = {}): TipContext => ({
  state: { seen: [] }, current: null, now: 1_000_000, mobile: false, ...over,
});

describe("pickTip", () => {
  test("shows an unseen page tip", () => {
    expect(pickTip("library-shared", ctx())?.id).toBe("library-shared");
  });

  test("never shows a tip twice, an unknown tip, or any tip when turned off", () => {
    expect(pickTip("library-shared", ctx({ state: { seen: ["library-shared"] } }))).toBeNull();
    expect(pickTip("nope", ctx())).toBeNull();
    expect(pickTip("comment", ctx({ state: { off: true, seen: [] } }))).toBeNull();
  });

  test("page tips wait for the gap after the last tip; action tips don't", () => {
    const recent = { seen: ["kinds"], last: 1_000_000 - TIP_GAP_MS + 1 };
    expect(pickTip("library-shared", ctx({ state: recent }))).toBeNull();
    expect(pickTip("comment", ctx({ state: recent }))?.id).toBe("comment");
    expect(pickTip("library-shared", ctx({ state: { ...recent, last: 1_000_000 - TIP_GAP_MS } }))?.id).toBe("library-shared");
  });

  test("one tip at a time: an action tip replaces a page tip, nothing replaces an action tip", () => {
    expect(pickTip("library-shared", ctx({ current: tip("search-filter") }))).toBeNull();
    expect(pickTip("comment", ctx({ current: tip("search-filter") }))?.id).toBe("comment");
    expect(pickTip("planner-task", ctx({ current: tip("comment") }))).toBeNull();
  });

  test("follows the journey: a tip waits for the tips it comes after", () => {
    expect(pickTip("connect-claude", ctx())).toBeNull();
    expect(pickTip("connect-claude", ctx({ state: { seen: ["doc-history"] } }))?.id).toBe("connect-claude");
  });

  test("desktop-only tips are skipped on phones", () => {
    expect(pickTip("mux-split", ctx({ mobile: true }))).toBeNull();
    expect(pickTip("mux-split", ctx())?.id).toBe("mux-split");
  });

  test("every prerequisite and editor tip names a real tip", () => {
    const ids = new Set(TIPS.map((t) => t.id));
    expect(TIPS.length).toBe(ids.size);
    for (const t of TIPS) for (const a of t.after ?? []) expect(ids.has(a)).toBe(true);
    for (const k of ["code", "markdown", "checklist", "sheet", "diagram"] as const)
      for (const id of editorTips(k)) expect(ids.has(id)).toBe(true);
  });
});

describe("editorTips", () => {
  test("points out full screen for the roomy kinds, not code", () => {
    for (const k of ["markdown", "sheet", "diagram"] as const) expect(editorTips(k)).toContain("fullscreen");
    expect(editorTips("code")).toEqual([]);
    expect(editorTips("markdown")).toEqual(expect.arrayContaining(["md-blocks", "md-preview"]));
  });
});

describe("placeTip", () => {
  const view = { width: 1000, height: 800 };
  const card = { width: 300, height: 150 };

  test("goes below the target, lined up with its left edge, arrow at its centre", () => {
    const p = placeTip({ top: 100, left: 200, width: 80, height: 30 }, card, view);
    expect(p).toEqual({ top: 140, left: 200, arrowX: 40, side: "below" });
  });

  test("goes above when there is no room below", () => {
    const p = placeTip({ top: 700, left: 200, width: 80, height: 30 }, card, view);
    expect(p.side).toBe("above");
    expect(p.top).toBe(700 - 10 - 150);
  });

  test("stays inside the window, with the arrow still under the target", () => {
    const p = placeTip({ top: 100, left: 950, width: 40, height: 30 }, card, view);
    expect(p.left).toBe(1000 - 12 - 300);
    expect(p.arrowX).toBe(970 - 688);
    expect(placeTip({ top: 100, left: 0, width: 20, height: 30 }, card, view).left).toBe(12);
  });
});
