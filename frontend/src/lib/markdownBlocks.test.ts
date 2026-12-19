import { describe, it, expect } from "bun:test";
import { marked } from "marked";
import {
  blockKind, continuation, isEmptyListItem, isOpenFence, joinBlocks, setBlockKind, splitBlocks,
} from "./markdownBlocks";

const html = (md: string) => marked.parse(md) as string;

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

describe("splitBlocks / joinBlocks", () => {
  it("splits top-level blocks and one block per list item", () => {
    const blocks = splitBlocks(DOC);
    expect(blocks[0]).toBe("# Title");
    expect(blocks[2]).toBe("```js\nconst a = 1;\n\nconst b = 2;\n```");
    expect(blocks).toContain("- one\n  - nested");
    expect(blocks).toContain("- two");
    expect(blocks).toContain("3. three");
    expect(blocks).toContain("- [x] done");
    expect(blocks[blocks.length - 1]).toBe("---");
  });

  it("round-trips to Markdown that renders the same", () => {
    expect(html(joinBlocks(splitBlocks(DOC)))).toBe(html(DOC));
    expect(joinBlocks(splitBlocks(DOC))).toBe(DOC);
  });

  it("gives no blocks for empty text", () => {
    expect(splitBlocks("")).toEqual([]);
    expect(splitBlocks("\n\n  \n")).toEqual([]);
    expect(joinBlocks([])).toBe("");
  });

  it("keeps list items of one kind together and renumbers numbered items", () => {
    expect(joinBlocks(["2. b", "1. a", "para"])).toBe("2. b\n3. a\n\npara");
    expect(joinBlocks(["- a", "- [ ] b"])).toBe("- a\n\n- [ ] b");
    expect(joinBlocks(["- a", "- b"])).toBe("- a\n- b");
  });
});

describe("blockKind / setBlockKind", () => {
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

  it("changes kind keeping the text", () => {
    expect(setBlockKind("hello", "h1")).toBe("# hello");
    expect(setBlockKind("# hello", "bullet")).toBe("- hello");
    expect(setBlockKind("- [x] hello", "numbered")).toBe("1. hello");
    expect(setBlockKind("1. hello", "paragraph")).toBe("hello");
    expect(setBlockKind("a\nb", "quote")).toBe("> a\n> b");
    expect(setBlockKind("> a\n> b", "code")).toBe("```\na\nb\n```");
    expect(setBlockKind("```js\nx\n```", "paragraph")).toBe("x");
    expect(setBlockKind("", "divider")).toBe("---");
    expect(setBlockKind("", "table")).toStartWith("| Column 1");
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
