import { describe, it, expect } from "bun:test";
import { applyFormat, applyResult, type FormatAction } from "./markdownFormat";

/** Runs an action on text where [ and ] mark the selection (| marks a bare cursor); returns the same notation. */
function run(marked: string, action: FormatAction): string {
  let doc = marked;
  let from: number, to: number;
  if (doc.includes("|")) {
    from = to = doc.indexOf("|");
    doc = doc.replace("|", "");
  } else {
    from = doc.indexOf("[");
    doc = doc.replace("[", "");
    to = doc.lastIndexOf("]");
    doc = doc.slice(0, to) + doc.slice(to + 1);
  }
  const r = applyFormat(doc, from, to, action);
  const out = applyResult(doc, r);
  const a = Math.min(r.anchor, r.head);
  const b = Math.max(r.anchor, r.head);
  return a === b ? out.slice(0, a) + "|" + out.slice(a) : out.slice(0, a) + "[" + out.slice(a, b) + "]" + out.slice(b);
}

describe("inline formats", () => {
  it("wraps a selection and keeps it selected", () => {
    expect(run("say [hello] world", "bold")).toBe("say **[hello]** world");
    expect(run("say [hello] world", "italic")).toBe("say _[hello]_ world");
    expect(run("say [hello] world", "strike")).toBe("say ~~[hello]~~ world");
    expect(run("say [hello] world", "code")).toBe("say `[hello]` world");
  });
  it("inserts a placeholder at a bare cursor", () => {
    expect(run("a |b", "bold")).toBe("a **[bold text]**b");
  });
  it("unwraps when the markers are just outside or inside the selection", () => {
    expect(run("say **[hello]** world", "bold")).toBe("say [hello] world");
    expect(run("say [**hello**] world", "bold")).toBe("say [hello] world");
  });
  it("keeps surrounding spaces outside the markers", () => {
    expect(run("say[ hello ]world", "bold")).toBe("say **[hello]** world");
  });
});

describe("line formats", () => {
  it("adds and toggles headings", () => {
    expect(run("Title|", "h1")).toBe("# Title|");
    expect(run("# Title|", "h1")).toBe("Title|");
    expect(run("# Title|", "h2")).toBe("## Title|");
    expect(run("## Title|", "h1")).toBe("# Title|");
  });
  it("makes bullet, numbered and task lists over every selected line, skipping blanks", () => {
    expect(run("[a\nb\n\nc]", "bullet")).toBe("[- a\n- b\n\n- c]");
    expect(run("[a\nb\nc]", "numbered")).toBe("[1. a\n2. b\n3. c]");
    expect(run("[a\nb]", "task")).toBe("[- [ ] a\n- [ ] b]");
  });
  it("toggles a list off and switches between kinds", () => {
    expect(run("[- a\n- b]", "bullet")).toBe("[a\nb]");
    expect(run("[- a\n- b]", "numbered")).toBe("[1. a\n2. b]");
    expect(run("[- [x] a\n- [ ] b]", "bullet")).toBe("[- a\n- b]");
    expect(run("  - a|", "bullet")).toBe("  a|");
  });
  it("only touches the lines the selection covers", () => {
    expect(run("x\n[a\n]y", "bullet")).toBe("x\n[- a]\ny");
  });
  it("quotes and unquotes", () => {
    expect(run("[a\n\nb]", "quote")).toBe("[> a\n>\n> b]");
    expect(run("[> a\n>\n> b]", "quote")).toBe("[a\n\nb]");
  });
});

describe("blocks", () => {
  it("makes a link from selected text, a URL, or nothing", () => {
    expect(run("see [docs] now", "link")).toBe("see [docs]([url]) now");
    expect(run("[https://x.dev]", "link")).toBe("[[link text]](https://x.dev)");
    expect(run("|", "link")).toBe("[[link text]](url)");
  });
  it("fences the selected lines and unfences them", () => {
    expect(run("[a\nb]", "codeblock")).toBe("```\n[a\nb]\n```");
    expect(run("text\n[code]\nmore", "codeblock")).toBe("text\n\n```\n[code]\n```\n\nmore");
    expect(run("[```\na\n```]", "codeblock")).toBe("[a]");
  });
  it("inserts a table and a rule on their own lines", () => {
    expect(run("intro|", "table")).toBe("intro\n\n| [Column 1] | Column 2 |\n| --- | --- |\n| Cell | Cell |");
    expect(run("a\n|\nb", "rule")).toBe("a\n\n---|\n\nb");
    expect(run("|", "rule")).toBe("---|");
  });
});
