// Block mode for Markdown pastes: the text split into top-level blocks (one per list item) and
// joined back. Pure, so it is tested without the editor (components/markdown/BlockEditor.tsx).
import { marked, type Tokens } from "marked";

export type BlockKind =
  | "paragraph" | "h1" | "h2" | "h3"
  | "bullet" | "numbered" | "task" | "quote"
  | "code" | "divider" | "table";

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

const LIST_ITEM = /^(\s*)(?:([-*+]) \[[ xX]\]|([-*+])|(\d+)([.)]))(?: |$)/;
const HEADING = /^(#{1,6})\s+/;
const FENCE = /^\s*(```|~~~)/;
const TABLE = "| Column 1 | Column 2 |\n| --- | --- |\n| Cell | Cell |";

/** The text's top-level blocks: one per Markdown block, and one per item of a list. */
export function splitBlocks(md: string): string[] {
  const blocks: string[] = [];
  for (const t of marked.lexer(md)) {
    if (t.type === "space") continue;
    if (t.type === "list") for (const item of (t as Tokens.List).items) blocks.push(item.raw.trimEnd());
    else blocks.push(t.raw.trimEnd());
  }
  return blocks.filter((b) => b.trim() !== "");
}

type ListKind = "bullet" | "numbered" | "task";

function listKind(raw: string): ListKind | null {
  const m = LIST_ITEM.exec(raw);
  if (!m) return null;
  return m[2] ? "task" : m[3] ? "bullet" : "numbered";
}

/** Joins blocks back into Markdown: list items of one kind in a row stay one list, numbered from the first. */
export function joinBlocks(blocks: string[]): string {
  let out = "";
  let prev: ListKind | null = null;
  let n = 0;
  for (const raw of blocks) {
    const kind = listKind(raw);
    let text = raw;
    if (kind === "numbered") {
      const m = LIST_ITEM.exec(raw)!;
      n = prev === "numbered" ? n + 1 : Number(m[4]);
      text = m[1] + n + raw.slice(m[1].length + m[4].length);
    }
    if (out) out += kind && kind === prev ? "\n" : "\n\n";
    out += text;
    prev = kind;
  }
  return out;
}

export function blockKind(raw: string): BlockKind {
  const list = listKind(raw);
  if (list) return list;
  const h = HEADING.exec(raw);
  if (h) return h[1].length === 1 ? "h1" : h[1].length === 2 ? "h2" : "h3";
  if (FENCE.test(raw)) return "code";
  if (raw.startsWith(">")) return "quote";
  if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(raw)) return "divider";
  if (raw.startsWith("|")) return "table";
  return "paragraph";
}

/** A block's text without its Markdown prefix (heading marks, list marker, quote marks, fences). */
function bareText(raw: string): string {
  switch (blockKind(raw)) {
    case "h1": case "h2": case "h3": return raw.replace(HEADING, "");
    case "bullet": case "numbered": case "task": return raw.replace(LIST_ITEM, "");
    case "quote": return raw.split("\n").map((l) => l.replace(/^> ?/, "")).join("\n");
    case "code": {
      const lines = raw.split("\n").slice(1);
      if (lines.length && FENCE.test(lines[lines.length - 1])) lines.pop();
      return lines.join("\n");
    }
    case "divider": return "";
    default: return raw;
  }
}

/** The block turned into another kind, keeping its text. */
export function setBlockKind(raw: string, kind: BlockKind): string {
  const text = bareText(raw);
  switch (kind) {
    case "paragraph": return text;
    case "h1": return "# " + text;
    case "h2": return "## " + text;
    case "h3": return "### " + text;
    case "bullet": return "- " + text;
    case "numbered": return "1. " + text;
    case "task": return "- [ ] " + text;
    case "quote": return text.split("\n").map((l) => "> " + l).join("\n");
    case "code": return "```\n" + text + "\n```";
    case "divider": return "---";
    case "table": return text ? text + "\n\n" + TABLE : TABLE;
  }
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
export const isEmptyListItem = (raw: string) => listKind(raw) !== null && raw.replace(LIST_ITEM, "").trim() === "";

/** An open code fence: Enter adds a line instead of a block. */
export const isOpenFence = (raw: string) => {
  if (!FENCE.test(raw)) return false;
  const lines = raw.split("\n");
  return lines.length < 2 || !FENCE.test(lines[lines.length - 1]);
};
