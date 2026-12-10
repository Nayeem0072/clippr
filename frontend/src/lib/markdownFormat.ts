// Formatting actions for the Markdown editor's toolbar. Pure: given the text and the selection,
// returns the one change to make and where the selection goes afterwards, so it can be tested
// without CodeMirror (components/markdown/MarkdownToolbar.tsx applies it to the editor).

export type FormatAction =
  | "bold" | "italic" | "strike" | "code"
  | "h1" | "h2" | "h3"
  | "bullet" | "numbered" | "task" | "quote"
  | "link" | "codeblock" | "table" | "rule";

export interface FormatResult {
  /** Replace doc[from, to) with insert. */
  from: number;
  to: number;
  insert: string;
  /** The selection after the change, in the new text. */
  anchor: number;
  head: number;
}

const INLINE: Record<"bold" | "italic" | "strike" | "code", { mark: string; placeholder: string }> = {
  bold: { mark: "**", placeholder: "bold text" },
  italic: { mark: "_", placeholder: "italic text" },
  strike: { mark: "~~", placeholder: "struck text" },
  code: { mark: "`", placeholder: "code" },
};

/** Wraps the selection in a marker, or unwraps it when it's already wrapped (inside or just outside). */
function toggleInline(doc: string, from: number, to: number, mark: string, placeholder: string): FormatResult {
  const n = mark.length;
  const sel = doc.slice(from, to);
  // Markers just outside the selection: **|text|**
  if (from >= n && doc.slice(from - n, from) === mark && doc.slice(to, to + n) === mark) {
    return { from: from - n, to: to + n, insert: sel, anchor: from - n, head: to - n };
  }
  // Markers inside the selection: |**text**|
  if (sel.length >= 2 * n && sel.startsWith(mark) && sel.endsWith(mark)) {
    const inner = sel.slice(n, sel.length - n);
    return { from, to, insert: inner, anchor: from, head: from + inner.length };
  }
  // Keep surrounding spaces outside the markers ("**word **" doesn't render as bold).
  const lead = sel.length - sel.trimStart().length;
  const trail = sel.length - sel.trimEnd().length;
  const core = sel.trim() || placeholder;
  const text = sel.slice(0, lead) + mark + core + mark + (sel.trim() ? sel.slice(sel.length - trail) : "");
  const start = from + lead + n;
  return { from, to, insert: text, anchor: start, head: start + core.length };
}

/** The whole lines the selection touches: [start, end). A selection ending at a line's start leaves that line out. */
function lineRange(doc: string, from: number, to: number): [number, number] {
  const start = doc.lastIndexOf("\n", from - 1) + 1;
  const endAt = to > from && doc[to - 1] === "\n" ? to - 1 : to;
  const nl = doc.indexOf("\n", endAt);
  return [start, nl === -1 ? doc.length : nl];
}

const HEADING = /^#{1,6}\s+/;
const ANY_LIST = /^(\s*)(?:[-*+] \[[ xX]\] |[-*+] |\d+[.)] )/;
const LIST_KIND = {
  bullet: /^\s*[-*+] (?!\[[ xX]\] )/,
  task: /^\s*[-*+] \[[ xX]\] /,
  numbered: /^\s*\d+[.)] /,
};

function editLines(doc: string, from: number, to: number, map: (lines: string[]) => string[]): FormatResult {
  const [start, end] = lineRange(doc, from, to);
  const lines = doc.slice(start, end).split("\n");
  const text = map(lines).join("\n");
  // A bare cursor stays at the end of its line; a selection covers the changed lines.
  if (from === to) return { from: start, to: end, insert: text, anchor: start + text.length, head: start + text.length };
  return { from: start, to: end, insert: text, anchor: start, head: start + text.length };
}

const filled = (lines: string[]) => {
  const some = lines.filter((l) => l.trim());
  return some.length ? some : lines;
};

function heading(doc: string, from: number, to: number, level: number): FormatResult {
  const prefix = "#".repeat(level) + " ";
  return editLines(doc, from, to, (lines) => {
    const all = filled(lines).every((l) => l.startsWith(prefix) && !l.startsWith(prefix.slice(0, -1) + "#"));
    return lines.map((l) => {
      if (!l.trim() && lines.length > 1) return l;
      const bare = l.replace(HEADING, "");
      return all ? bare : prefix + bare;
    });
  });
}

function list(doc: string, from: number, to: number, kind: "bullet" | "numbered" | "task"): FormatResult {
  return editLines(doc, from, to, (lines) => {
    const all = filled(lines).every((l) => LIST_KIND[kind].test(l));
    let n = 0;
    return lines.map((l) => {
      if (!l.trim() && lines.length > 1) return l;
      const m = ANY_LIST.exec(l);
      const indent = m ? m[1] : (/^\s*/.exec(l)?.[0] ?? "");
      const bare = m ? l.slice(m[0].length) : l.slice(indent.length);
      if (all) return indent + bare;
      n += 1;
      const mark = kind === "bullet" ? "- " : kind === "task" ? "- [ ] " : `${n}. `;
      return indent + mark + bare;
    });
  });
}

function quote(doc: string, from: number, to: number): FormatResult {
  return editLines(doc, from, to, (lines) => {
    const all = filled(lines).every((l) => l.startsWith(">"));
    return lines.map((l) => (all ? l.replace(/^> ?/, "") : l.trim() ? "> " + l : ">"));
  });
}

/** Blank lines needed before / after a block inserted at [from, to) so it stands on its own. */
function padding(doc: string, from: number, to: number): [string, string] {
  let before = "";
  if (from > 0 && doc[from - 1] !== "\n") before = "\n\n";
  else if (from > 1 && doc[from - 2] !== "\n") before = "\n";
  let after = "";
  if (to < doc.length && doc[to] !== "\n") after = "\n\n";
  else if (to < doc.length - 1 && doc[to + 1] !== "\n") after = "\n";
  return [before, after];
}

function block(doc: string, from: number, to: number, body: string, selStart: number, selEnd: number): FormatResult {
  const [before, after] = padding(doc, from, to);
  const at = from + before.length;
  return { from, to, insert: before + body + after, anchor: at + selStart, head: at + selEnd };
}

function link(doc: string, from: number, to: number): FormatResult {
  const sel = doc.slice(from, to);
  if (sel && !sel.includes("\n")) {
    if (/^(https?:\/\/|mailto:)\S+$/i.test(sel.trim())) {
      const label = "link text";
      return { from, to, insert: `[${label}](${sel.trim()})`, anchor: from + 1, head: from + 1 + label.length };
    }
    const text = `[${sel}](url)`;
    const urlAt = from + sel.length + 3;
    return { from, to, insert: text, anchor: urlAt, head: urlAt + 3 };
  }
  const label = "link text";
  return { from, to, insert: `[${label}](url)`, anchor: from + 1, head: from + 1 + label.length };
}

function codeBlock(doc: string, from: number, to: number): FormatResult {
  const [start, end] = lineRange(doc, from, to);
  const body = doc.slice(start, end);
  const lines = body.split("\n");
  // Already fenced: remove the fences.
  if (lines.length >= 2 && /^```/.test(lines[0]) && /^```\s*$/.test(lines[lines.length - 1])) {
    const inner = lines.slice(1, -1).join("\n");
    return { from: start, to: end, insert: inner, anchor: start, head: start + inner.length };
  }
  const [before, after] = padding(doc, start, end);
  const text = before + "```\n" + body + "\n```" + after;
  const inner = start + before.length + 4;
  return { from: start, to: end, insert: text, anchor: inner, head: inner + body.length };
}

const TABLE = "| Column 1 | Column 2 |\n| --- | --- |\n| Cell | Cell |";

export function applyFormat(doc: string, from: number, to: number, action: FormatAction): FormatResult {
  if (from > to) [from, to] = [to, from];
  switch (action) {
    case "bold":
    case "italic":
    case "strike":
    case "code":
      return toggleInline(doc, from, to, INLINE[action].mark, INLINE[action].placeholder);
    case "h1": return heading(doc, from, to, 1);
    case "h2": return heading(doc, from, to, 2);
    case "h3": return heading(doc, from, to, 3);
    case "bullet":
    case "numbered":
    case "task":
      return list(doc, from, to, action);
    case "quote": return quote(doc, from, to);
    case "link": return link(doc, from, to);
    case "codeblock": return codeBlock(doc, from, to);
    case "table": return block(doc, from, to, TABLE, 2, 10);
    case "rule": return block(doc, from, to, "---", 3, 3);
  }
}

/** Applies a result to a string (for tests and non-editor callers). */
export const applyResult = (doc: string, r: FormatResult) => doc.slice(0, r.from) + r.insert + doc.slice(r.to);
