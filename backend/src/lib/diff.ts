/**
 * Line diff (Myers' O(ND) algorithm) and unified-diff style hunks, for paste version history.
 * No dependencies so it runs the same on Bun and Vercel's Node runtime.
 */

export type DiffLine = { type: "ctx" | "add" | "del"; text: string; oldNo: number | null; newNo: number | null };
export type Hunk = { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: DiffLine[] };
export type DiffResult = { added: number; removed: number; hunks: Hunk[]; truncated: boolean };

/** Past this many lines on either side, or this much work, the diff gives up (truncated: true). */
export const MAX_DIFF_LINES = 20000;
// Bounds memory: the trace keeps one array per edit step (about 8 MB at this limit).
const MAX_EDIT_DISTANCE = 1000;

export function splitLines(s: string): string[] {
  if (s === "") return [];
  const lines = s.replace(/\r\n?/g, "\n").split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** Edit script from a to b as a list of ops, or null when the texts are too different/large. */
function myers(a: string[], b: string[]): ("=" | "-" | "+")[] | null {
  const n = a.length;
  const m = b.length;
  const max = Math.min(n + m, MAX_EDIT_DISTANCE);
  const off = max + 1;
  let v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    const next = v.slice();
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      next[off + k] = x;
      if (x >= n && y >= m) {
        trace.push(next);
        return backtrack(trace, a.length, b.length, off);
      }
    }
    v = next;
  }
  return null;
}

function backtrack(trace: Int32Array[], n: number, m: number, off: number): ("=" | "-" | "+")[] {
  const ops: ("=" | "-" | "+")[] = [];
  let x = n;
  let y = m;
  // trace[d] is the state before round d; trace[d + 1] is after it.
  for (let d = trace.length - 2; d >= 0; d--) {
    const v = trace[d];
    const k = x - y;
    const prevK = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? k + 1 : k - 1;
    const prevX = d === 0 ? 0 : v[off + prevK];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) { ops.push("="); x--; y--; }
    if (d > 0) {
      if (x === prevX) { ops.push("+"); y--; } else { ops.push("-"); x--; }
    }
  }
  while (x > 0 && y > 0) { ops.push("="); x--; y--; }
  return ops.reverse();
}

/** Diff two texts by line, grouped into hunks with `context` unchanged lines around changes. */
export function diffText(before: string, after: string, context = 3): DiffResult {
  const a = splitLines(before);
  const b = splitLines(after);
  if (a.length > MAX_DIFF_LINES || b.length > MAX_DIFF_LINES) return { added: 0, removed: 0, hunks: [], truncated: true };

  // Trim the common head and tail first: most edits are small, and it keeps Myers cheap.
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const midOps = myers(a.slice(head, a.length - tail), b.slice(head, b.length - tail));
  if (!midOps) return { added: 0, removed: 0, hunks: [], truncated: true };
  const ops = [...Array(head).fill("="), ...midOps, ...Array(tail).fill("=")] as ("=" | "-" | "+")[];

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  for (const op of ops) {
    if (op === "=") { lines.push({ type: "ctx", text: a[i], oldNo: i + 1, newNo: j + 1 }); i++; j++; }
    else if (op === "-") { lines.push({ type: "del", text: a[i], oldNo: i + 1, newNo: null }); i++; removed++; }
    else { lines.push({ type: "add", text: b[j], oldNo: null, newNo: j + 1 }); j++; added++; }
  }

  // Keep changed lines plus `context` lines either side; merge overlapping windows into hunks.
  const keep = new Array(lines.length).fill(false);
  lines.forEach((l, idx) => {
    if (l.type === "ctx") return;
    for (let k = Math.max(0, idx - context); k <= Math.min(lines.length - 1, idx + context); k++) keep[k] = true;
  });
  const hunks: Hunk[] = [];
  let cur: Hunk | null = null;
  let oldSeen = 0; // old/new lines before the current one
  let newSeen = 0;
  lines.forEach((l, idx) => {
    if (keep[idx]) {
      if (!cur) {
        cur = { oldStart: oldSeen, oldLines: 0, newStart: newSeen, newLines: 0, lines: [] };
        hunks.push(cur);
      }
      cur.lines.push(l);
      if (l.type !== "add") cur.oldLines++;
      if (l.type !== "del") cur.newLines++;
    } else {
      cur = null;
    }
    if (l.type !== "add") oldSeen++;
    if (l.type !== "del") newSeen++;
  });
  // As in `diff -u`: a side with lines starts at its first line; an empty side names the line before.
  for (const h of hunks) {
    if (h.oldLines > 0) h.oldStart++;
    if (h.newLines > 0) h.newStart++;
  }
  return { added, removed, hunks, truncated: false };
}

/** Unified diff text (for MCP / plain-text readers). */
export function formatUnified(diff: DiffResult, labels: { from: string; to: string }): string {
  if (diff.truncated) return "The versions are too large or too different to diff line by line.";
  if (diff.hunks.length === 0) return "No changes.";
  const out = [`--- ${labels.from}`, `+++ ${labels.to}`];
  for (const h of diff.hunks) {
    out.push(`@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`);
    for (const l of h.lines) out.push(`${l.type === "add" ? "+" : l.type === "del" ? "-" : " "}${l.text}`);
  }
  return out.join("\n");
}
