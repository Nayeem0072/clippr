import { describe, it, expect } from "bun:test";
import { checklistProgress, findChecklistItem, parseChecklist, renderChecklist, serializeChecklist, validateChecklist } from "./checklist.js";

describe("checklist", () => {
  it("parses and serializes task lines", () => {
    const items = parseChecklist("- [ ] a\n- [x] b\n- [X]  c  ");
    expect(items).toEqual([
      { checked: false, text: "a" },
      { checked: true, text: "b" },
      { checked: true, text: "c" },
    ]);
    expect(serializeChecklist(items!)).toBe("- [ ] a\n- [x] b\n- [x] c");
  });
  it("rejects lines that aren't tasks", () => {
    expect(parseChecklist("- [ ] a\nhello")).toBeNull();
    expect(parseChecklist("* [ ] a")).toBeNull();
  });
  it("validates and returns searchable text", () => {
    expect(validateChecklist("- [x] a\r\n- [ ] b")).toEqual({
      ok: true,
      items: [{ checked: true, text: "a" }, { checked: false, text: "b" }],
      content: "- [x] a\n- [ ] b",
      text: "a\nb",
    });
    for (const bad of ["", "   ", "\n\n", "- [ ] ", 42]) expect(validateChecklist(bad).ok).toBe(false);
  });
});

describe("findChecklistItem", () => {
  const items = [
    { checked: false, text: "Write tests" },
    { checked: false, text: "Rate-limit forwarding" },
    { checked: false, text: "Rate-limit logins" },
    { checked: false, text: "rate-limit" },
  ];
  it("finds by 1-based number", () => {
    expect(findChecklistItem(items, 2)).toEqual({ ok: true, index: 1 });
    expect(findChecklistItem(items, 0).ok).toBe(false);
    expect(findChecklistItem(items, 5).ok).toBe(false);
    expect(findChecklistItem(items, 1.5).ok).toBe(false);
  });
  it("prefers exact text, then case-insensitive, then a unique substring", () => {
    expect(findChecklistItem(items, "rate-limit")).toEqual({ ok: true, index: 3 });
    expect(findChecklistItem(items, "WRITE TESTS")).toEqual({ ok: true, index: 0 });
    expect(findChecklistItem(items, "logins")).toEqual({ ok: true, index: 2 });
  });
  it("refuses ambiguous or missing matches", () => {
    const amb = findChecklistItem(items, "limit");
    expect(amb.ok).toBe(false);
    expect(findChecklistItem(items, "nope").ok).toBe(false);
    expect(findChecklistItem(items, "").ok).toBe(false);
    expect(findChecklistItem(items, null).ok).toBe(false);
  });
});

describe("renderChecklist", () => {
  it("numbers items and shows ticks", () => {
    const items = [{ checked: true, text: "a" }, { checked: false, text: "b" }];
    expect(renderChecklist(items)).toBe("1. [x] a\n2. [ ] b");
    expect(checklistProgress(items)).toBe("1 of 2 done");
  });
});
