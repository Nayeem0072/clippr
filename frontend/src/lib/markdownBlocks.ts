import { marked, type Tokens } from "marked";

export type BlockKind =
  | "paragraph" | "h1" | "h2" | "h3"
  | "bullet" | "numbered" | "task" | "quote"
  | "code" | "divider" | "table";

/**
 * One block of a Markdown text. Blocks from `splitBlocks` also carry the text that followed them
 * (`after`), their place in the original text (`n`) and their kind then (`kind`), so `joinBlocks`
 * puts untouched neighbours back exactly as they were.
 */
export interface Piece {
  raw: string;
  after?: string;
  n?: number;
  kind?: BlockKind;
  /** Whitespace before the first block of the text. */
  before?: string;
  /** The text's last block: `after` is the end of the text. */
  last?: boolean;
}

export const BLOCK_KINDS: { kind: BlockKind; label: string; hint: string }[] = [
  { kind: "paragraph", label: "Text", hint: "Plain paragraph" },
  { kind: "h1", label: "Heading 1", hint: "#" },
  { kind: "h2", label: "Heading 2", hint: "##" },
  { kind: "h3", label: "Heading 3", hint: "###" },
  { kind: "bullet", label: "Bulleted list", hint: "-" },
  { kind: "numbered", label: "Numbered list", hint: "1." },
  { kind: "task", label: "To-do", hint: "- [ ]" },
  { kind: "quote", label: "Quote", hint: ">" },
  { kind: "code", label: "Code block", hint: "```" },
  { kind: "divider", label: "Divider", hint: "---" },
  { kind: "table", label: "Table", hint: "| |" },
];

/** What a new block of each kind starts as. */
export const BLOCK_START: Record<BlockKind, string> = {
  paragraph: "",
  h1: "# ",
  h2: "## ",
  h3: "### ",
  bullet: "- ",
  numbered: "1. ",
  task: "- [ ] ",
  quote: "> ",
  code: "```\n\n```",
  divider: "---",
  table: "| Column 1 | Column 2 |\n| --- | --- |\n| Cell | Cell |",
};

const LIST_ITEM = /^(\s*)(?:([-*+]) \[[ xX]\]|([-*+])|(\d+)([.)]))(?: |$)/;
const HEADING = /^(#{1,6})\s+/;
const FENCE = /^\s*(```|~~~)/;

/** The text's top-level blocks, one per Markdown block and one per list item. */
export function splitBlocks(md: string): Piece[] {
  const raws: string[] = [];
  for (const t of marked.lexer(md)) {
    if (t.type === "space") continue;
    if (t.type === "list") for (const item of (t as Tokens.List).items) raws.push(item.raw.trimEnd());
    else raws.push(t.raw.trimEnd());
  }
  const pieces: Piece[] = [];
  let at = 0;
  let before = "";
  raws.forEach((raw, n) => {
    if (raw.trim() === "") return;
    const start = md.indexOf(raw, at);
    if (start < 0) {
      pieces.push({ raw, kind: blockKind(raw) });
      return;
    }
    const gap = md.slice(at, start);
    const prev = pieces[pieces.length - 1];
    if (!prev) before = gap;
    else if (gap.trim() === "") prev.after = gap;
    else {
      prev.raw += gap.trimEnd();
      prev.after = gap.slice(gap.trimEnd().length);
    }
    at = start + raw.length;
    pieces.push({ raw, n, kind: blockKind(raw) });
  });
  const last = pieces[pieces.length - 1];
  if (!last) return [];
  last.after = md.slice(at);
  last.last = true;
  if (before.trim() === "") pieces[0].before = before;
  else pieces[0].raw = before + pieces[0].raw;
  return pieces;
}

/** Which list an item belongs to: bullets and to-dos with the same marker are one list. */
function listKey(raw: string): string | null {
  const m = LIST_ITEM.exec(raw);
  if (!m) return null;
  return m[2] || m[3] ? `b${m[2] || m[3]}` : `n${m[5]}`;
}

/** Renumbers runs of numbered items that are out of order, from the run's smallest number. */
function renumber(pieces: Piece[]): Piece[] {
  const out = pieces.map((p) => ({ ...p }));
  let i = 0;
  while (i < out.length) {
    const key = listKey(out[i].raw);
    let j = i;
    while (key?.startsWith("n") && j < out.length && listKey(out[j].raw) === key) j++;
    if (j === i) {
      i++;
      continue;
    }
    const run = out.slice(i, j);
    const nums = run.map((p) => Number(LIST_ITEM.exec(p.raw)![4]));
    const inOrder = nums.every((x, k) => x === nums[0] + k) || nums.every((x) => x === nums[0]);
    if (!inOrder) {
      const start = Math.min(...nums);
      run.forEach((p, k) => {
        const m = LIST_ITEM.exec(p.raw)!;
        p.raw = m[1] + (start + k) + p.raw.slice(m[1].length + m[4].length);
      });
    }
    i = j;
  }
  return out;
}

/**
 * Joins blocks back into Markdown. Blocks that are still next to their original neighbour, with
 * neither changing kind, keep the text that was between them; others get a blank line, or a line
 * break between items of the same list.
 */
export function joinBlocks(pieces: Piece[]): string {
  const out = renumber(pieces);
  let md = out.find((p) => p.before !== undefined)?.before ?? "";
  out.forEach((p, i) => {
    md += p.raw;
    const next = out[i + 1];
    if (!next) return;
    const keep =
      p.after !== undefined && p.n !== undefined && next.n === p.n + 1 &&
      blockKind(p.raw) === p.kind && blockKind(next.raw) === next.kind;
    const key = listKey(p.raw);
    md += keep ? p.after : key && key === listKey(next.raw) ? "\n" : "\n\n";
  });
  return md + (out.find((p) => p.last)?.after ?? "");
}

export function blockKind(raw: string): BlockKind {
  const m = LIST_ITEM.exec(raw);
  if (m) return m[2] ? "task" : m[3] ? "bullet" : "numbered";
  const h = HEADING.exec(raw);
  if (h) return h[1].length === 1 ? "h1" : h[1].length === 2 ? "h2" : "h3";
  if (FENCE.test(raw)) return "code";
  if (raw.startsWith(">")) return "quote";
  if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(raw)) return "divider";
  if (raw.startsWith("|")) return "table";
  return "paragraph";
}

/** The start of the block that Enter makes after this one: the same list marker, or nothing. */
export function continuation(raw: string): string {
  const m = LIST_ITEM.exec(raw);
  if (!m) return "";
  if (m[2]) return `${m[1]}${m[2]} [ ] `;
  if (m[3]) return `${m[1]}${m[3]} `;
  return `${m[1]}${Number(m[4]) + 1}${m[5]} `;
}

/** A list item with nothing after its marker. */
export const isEmptyListItem = (raw: string) => LIST_ITEM.test(raw) && raw.replace(LIST_ITEM, "").trim() === "";

/** An open code fence: Enter adds a line instead of a block. */
export const isOpenFence = (raw: string) => {
  if (!FENCE.test(raw)) return false;
  const lines = raw.split("\n");
  return lines.length < 2 || !FENCE.test(lines[lines.length - 1]);
};
