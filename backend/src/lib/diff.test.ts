import { describe, it, expect } from "bun:test";
import { diffText, formatUnified, splitLines } from "./diff.js";

const apply = (before: string, d: ReturnType<typeof diffText>) => {
  // Rebuild "after" from "before" using the hunks, to check the diff is faithful.
  const a = splitLines(before);
  const out: string[] = [];
  let i = 0;
  for (const h of d.hunks) {
    const start = h.oldLines > 0 ? h.oldStart - 1 : h.oldStart;
    while (i < start) out.push(a[i++]);
    for (const l of h.lines) {
      if (l.type === "ctx") { out.push(a[i++]); }
      else if (l.type === "del") { i++; }
      else out.push(l.text);
    }
  }
  while (i < a.length) out.push(a[i++]);
  return out;
};

describe("diffText", () => {
  it("reports no changes for equal texts", () => {
    const d = diffText("a\nb\n", "a\nb");
    expect(d.hunks).toEqual([]);
    expect(formatUnified(d, { from: "x", to: "y" })).toBe("No changes.");
  });

  it("finds a changed line with context", () => {
    const before = "1\n2\n3\n4\n5\n6\n7\n8\n9";
    const after = "1\n2\n3\n4\nFIVE\n6\n7\n8\n9";
    const d = diffText(before, after);
    expect(d.added).toBe(1);
    expect(d.removed).toBe(1);
    expect(d.hunks).toHaveLength(1);
    expect(d.hunks[0]).toMatchObject({ oldStart: 2, oldLines: 7, newStart: 2, newLines: 7 });
    expect(formatUnified(d, { from: "a", to: "b" })).toContain("@@ -2,7 +2,7 @@\n 2\n 3\n 4\n-5\n+FIVE\n 6");
  });

  it("splits far-apart changes into separate hunks", () => {
    const lines = Array.from({ length: 30 }, (_, i) => `l${i}`);
    const changed = [...lines];
    changed[2] = "X";
    changed[27] = "Y";
    const d = diffText(lines.join("\n"), changed.join("\n"));
    expect(d.hunks).toHaveLength(2);
    expect(apply(lines.join("\n"), d)).toEqual(changed);
  });

  it("handles adds to and deletes from empty texts", () => {
    const add = diffText("", "a\nb");
    expect(add).toMatchObject({ added: 2, removed: 0 });
    expect(add.hunks[0]).toMatchObject({ oldStart: 0, oldLines: 0, newStart: 1, newLines: 2 });
    const del = diffText("a\nb", "");
    expect(del).toMatchObject({ added: 0, removed: 2 });
    expect(del.hunks[0]).toMatchObject({ oldStart: 1, oldLines: 2, newStart: 0, newLines: 0 });
  });

  it("is faithful on random edits", () => {
    let seed = 42;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let t = 0; t < 200; t++) {
      const a = Array.from({ length: Math.floor(rnd() * 25) }, () => "abcde"[Math.floor(rnd() * 5)]);
      const b = a.filter(() => rnd() > 0.3).flatMap((x) => (rnd() > 0.8 ? [x, "z"] : [x]));
      const d = diffText(a.join("\n"), b.join("\n"), Math.floor(rnd() * 3));
      expect(apply(a.join("\n"), d)).toEqual(b);
      expect(d.added - d.removed).toBe(b.length - a.length);
    }
  });

  it("gives up on huge rewrites instead of using lots of memory", () => {
    const a = Array.from({ length: 3000 }, (_, i) => `a${i}`).join("\n");
    const b = Array.from({ length: 3000 }, (_, i) => `b${i}`).join("\n");
    expect(diffText(a, b).truncated).toBe(true);
  });
});
