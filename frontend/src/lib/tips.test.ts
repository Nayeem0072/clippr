import { describe, expect, test } from "bun:test";
import { TIPS, TIP_GAP_MS, pickTip, type TipContext } from "./tips";

const tip = (id: string) => TIPS.find((t) => t.id === id)!;
const ctx = (over: Partial<TipContext> = {}): TipContext => ({
  state: { seen: [] }, current: null, now: 1_000_000, mobile: false, ...over,
});

describe("pickTip", () => {
  test("shows an unseen page tip", () => {
    expect(pickTip("library", ctx())?.id).toBe("library");
  });

  test("never shows a tip twice, an unknown tip, or any tip when turned off", () => {
    expect(pickTip("library", ctx({ state: { seen: ["library"] } }))).toBeNull();
    expect(pickTip("nope", ctx())).toBeNull();
    expect(pickTip("first-paste", ctx({ state: { off: true, seen: [] } }))).toBeNull();
  });

  test("page tips wait for the gap after the last tip; action tips don't", () => {
    const recent = { seen: ["new"], last: 1_000_000 - TIP_GAP_MS + 1 };
    expect(pickTip("library", ctx({ state: recent }))).toBeNull();
    expect(pickTip("first-paste", ctx({ state: recent }))?.id).toBe("first-paste");
    expect(pickTip("library", ctx({ state: { ...recent, last: 1_000_000 - TIP_GAP_MS } }))?.id).toBe("library");
  });

  test("one tip at a time: an action tip replaces a page tip, nothing replaces an action tip", () => {
    expect(pickTip("library", ctx({ current: tip("search") }))).toBeNull();
    expect(pickTip("first-paste", ctx({ current: tip("search") }))?.id).toBe("first-paste");
    expect(pickTip("comment", ctx({ current: tip("first-paste") }))).toBeNull();
  });

  test("follows the journey: a tip waits for the tips it comes after", () => {
    expect(pickTip("doc", ctx())).toBeNull();
    expect(pickTip("doc", ctx({ state: { seen: ["first-paste"] } }))?.id).toBe("doc");
  });

  test("desktop-only tips are skipped on phones", () => {
    const state = { seen: ["new", "first-paste"] };
    expect(pickTip("command-palette", ctx({ state, mobile: true }))).toBeNull();
    expect(pickTip("command-palette", ctx({ state }))?.id).toBe("command-palette");
  });

  test("every prerequisite names a real tip", () => {
    const ids = new Set(TIPS.map((t) => t.id));
    expect(TIPS.length).toBe(ids.size);
    for (const t of TIPS) for (const a of t.after ?? []) expect(ids.has(a)).toBe(true);
  });
});
