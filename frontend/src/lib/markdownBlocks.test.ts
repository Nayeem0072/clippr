import { describe, it, expect } from "bun:test";
import { marked } from "marked";
import {
  BLOCK_START, blockKind, continuation, isEmptyListItem, isOpenFence, joinBlocks, splitBlocks, type Piece,
} from "./markdownBlocks";

const html = (md: string) => marked.parse(md) as string;
const raws = (md: string) => splitBlocks(md).map((p) => p.raw);
const fresh = (...r: string[]): Piece[] => r.map((raw) => ({ raw }));
const editAt = (md: string, i: number, raw: string) =>
  joinBlocks(splitBlocks(md).map((p, j) => (j === i ? { ...p, raw } : p)));

const DOC = [
  "# Title",
  "",
  "A paragraph\nwith a soft break.",
  "",
  "```js",
  "const a = 1;",
  "",
  "const b = 2;",
  "```",
  "",
  "| A | B |",
  "|---|---|",
  "| 1 | 2 |",
  "",
  "- one",
  "  - nested",
  "- two",
  "",
  "3. three",
  "4. four",
  "",
  "- [ ] todo",
  "- [x] done",
  "",
  "> quoted",
  "> more",
  "",
  "<div>raw html</div>",
  "",
  "---",
].join("\n");

const MESSY = "\n\nIntro\n\n\n\n- loose a\n\n- loose b\n\n1. lazy\n1. lazy\n\n- a\n- [ ] b\n- c\n\npara\n- list after para\n";

describe("splitBlocks", () => {
  it("gives one block per Markdown block and per list item", () => {
    const blocks = raws(DOC);
    expect(blocks[0]).toBe("# Title");
    expect(blocks[2]).toBe("```js\nconst a = 1;\n\nconst b = 2;\n```");
    expect(blocks).toContain("- one\n  - nested");
    expect(blocks).toContain("- two");
    expect(blocks).toContain("3. three");
    expect(blocks).toContain("- [x] done");
    expect(blocks[blocks.length - 1]).toBe("---");
  });

  it("gives no blocks for empty text", () => {
    expect(splitBlocks("")).toEqual([]);
    expect(splitBlocks("\n\n  \n")).toEqual([]);
    expect(joinBlocks([])).toBe("");
  });
});

describe("joinBlocks", () => {
  it("gives back the exact text when nothing changed", () => {
    expect(joinBlocks(splitBlocks(DOC))).toBe(DOC);
    expect(joinBlocks(splitBlocks(MESSY))).toBe(MESSY);
  });

  it("changes only the edited block", () => {
    const i = raws(MESSY).indexOf("Intro");
    expect(editAt(MESSY, i, "Intro edited")).toBe(MESSY.replace("Intro", "Intro edited"));
    const j = raws(MESSY).indexOf("- [ ] b");
    expect(editAt(MESSY, j, "- [x] b")).toBe(MESSY.replace("- [ ] b", "- [x] b"));
  });

  it("keeps a mixed to-do and bullet list one tight list", () => {
    const md = "- a\n- [ ] b\n- c";
    expect(html(editAt(md, 0, "- a2"))).toBe(html("- a2\n- [ ] b\n- c"));
    expect(joinBlocks(fresh("- a", "- [ ] b"))).toBe("- a\n- [ ] b");
    expect(joinBlocks(fresh("- a", "* b"))).toBe("- a\n\n* b");
  });

  it("renumbers a reordered numbered list from its smallest number", () => {
    const [a, b, c] = splitBlocks("1. a\n2. b\n3. c");
    expect(joinBlocks([c, a, b])).toBe("1. c\n2. a\n3. b");
    const [x, y, z] = splitBlocks("5. x\n6. y\n7. z");
    expect(joinBlocks([z, x, y])).toBe("5. z\n6. x\n7. y");
    expect(joinBlocks(fresh("1. a", "1. b"))).toBe("1. a\n1. b");
  });

  it("separates new and moved blocks safely", () => {
    expect(joinBlocks(fresh("one", "two", "- a", "- b", "three"))).toBe("one\n\ntwo\n\n- a\n- b\n\nthree");
    const md = "para\n- item";
    const [p, item] = splitBlocks(md);
    expect(joinBlocks([p, { ...item, raw: "item" }])).toBe("para\n\nitem");
    expect(joinBlocks([item, p])).toBe("- item\n\npara");
  });

  it("keeps the text's leading and trailing whitespace", () => {
    const [first, second] = splitBlocks("\nA\n\nB\n");
    expect(joinBlocks([second, first])).toBe("\nB\n\nA\n");
  });
});

describe("blockKind / BLOCK_START", () => {
  it("recognises each kind", () => {
    expect(blockKind("## Hi")).toBe("h2");
    expect(blockKind("- a")).toBe("bullet");
    expect(blockKind("- [ ] a")).toBe("task");
    expect(blockKind("1) a")).toBe("numbered");
    expect(blockKind("> a")).toBe("quote");
    expect(blockKind("```\nx\n```")).toBe("code");
    expect(blockKind("***")).toBe("divider");
    expect(blockKind("| a |")).toBe("table");
    expect(blockKind("plain")).toBe("paragraph");
  });

  it("starts each kind as that kind", () => {
    for (const k of ["h1", "h2", "h3", "bullet", "numbered", "task"] as const) expect(blockKind(BLOCK_START[k] + "x")).toBe(k);
    for (const k of ["paragraph", "code", "divider", "table"] as const) expect(blockKind(BLOCK_START[k])).toBe(k);
  });
});

describe("continuation", () => {
  it("continues lists and nothing else", () => {
    expect(continuation("- a")).toBe("- ");
    expect(continuation("* a")).toBe("* ");
    expect(continuation("  - [x] a")).toBe("  - [ ] ");
    expect(continuation("9. a")).toBe("10. ");
    expect(continuation("1) a")).toBe("2) ");
    expect(continuation("# a")).toBe("");
    expect(continuation("text")).toBe("");
  });

  it("spots empty list items and open fences", () => {
    expect(isEmptyListItem("- ")).toBe(true);
    expect(isEmptyListItem("- [ ] ")).toBe(true);
    expect(isEmptyListItem("- a")).toBe(false);
    expect(isEmptyListItem("")).toBe(false);
    expect(isOpenFence("```js\nx")).toBe(true);
    expect(isOpenFence("```js\nx\n```")).toBe(false);
    expect(isOpenFence("text")).toBe(false);
  });
});
