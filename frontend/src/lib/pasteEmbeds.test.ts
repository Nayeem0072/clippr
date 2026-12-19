import { describe, it, expect } from "bun:test";
import { blockEmbedSlug, embedKindLabel, embedSegments, embedSlug, findEmbeds, insertEmbed, MAX_EMBEDS, pasteUrl } from "./pasteEmbeds";

const O = "https://clippr.test";

describe("embedSlug", () => {
  it("takes a link to a paste on this site, absolute, relative or in <…>", () => {
    expect(embedSlug("https://clippr.test/docs/Ab_1-x", O)).toBe("Ab_1-x");
    expect(embedSlug("  https://clippr.test/docs/abc/  ", O)).toBe("abc");
    expect(embedSlug("/docs/abc", O)).toBe("abc");
    expect(embedSlug("<https://clippr.test/docs/abc>", O)).toBe("abc");
  });

  it("leaves other links and text alone", () => {
    expect(embedSlug("https://other.test/docs/abc", O)).toBeNull();
    expect(embedSlug("https://clippr.test/abc", O)).toBeNull();
    expect(embedSlug("https://clippr.test/docs/abc/history", O)).toBeNull();
    expect(embedSlug("https://clippr.test/docs/abc?x=1", O)).toBeNull();
    expect(embedSlug("https://clippr.test/docs/abc#c-1", O)).toBeNull();
    expect(embedSlug("see https://clippr.test/docs/abc", O)).toBeNull();
    expect(embedSlug("[deploy](https://clippr.test/docs/abc)", O)).toBeNull();
    expect(embedSlug("abc", O)).toBeNull();
    expect(embedSlug("", O)).toBeNull();
  });
});

describe("findEmbeds", () => {
  it("finds links alone in a top-level paragraph, with their place in the text", () => {
    const md = "Intro\n\nhttps://clippr.test/docs/one\n\n  /docs/two\n";
    const found = findEmbeds(md, O);
    expect(found.map((e) => e.slug)).toEqual(["one", "two"]);
    expect(md.slice(found[0].from, found[0].to)).toBe("https://clippr.test/docs/one");
    expect(md.slice(found[1].from, found[1].to)).toBe("/docs/two");
  });

  it("skips links in code, lists, quotes and sentences", () => {
    const md = [
      "```",
      "https://clippr.test/docs/code",
      "```",
      "",
      "- https://clippr.test/docs/list",
      "",
      "> https://clippr.test/docs/quote",
      "",
      "Read https://clippr.test/docs/sentence first.",
      "",
      "    https://clippr.test/docs/indented",
    ].join("\n");
    expect(findEmbeds(md, O)).toEqual([]);
  });

  it("shows only the first MAX_EMBEDS links as embeds", () => {
    const md = Array.from({ length: MAX_EMBEDS + 5 }, (_, i) => `/docs/p${i}`).join("\n\n");
    const found = findEmbeds(md, O);
    expect(found).toHaveLength(MAX_EMBEDS);
    expect(found[MAX_EMBEDS - 1].slug).toBe(`p${MAX_EMBEDS - 1}`);
    expect(embedSegments(md, O).filter((s) => "embed" in s)).toHaveLength(MAX_EMBEDS);
  });

  it("finds a repeated link each time", () => {
    const md = "/docs/a\n\ntext\n\n/docs/a\n";
    expect(findEmbeds(md, O).map((e) => e.from)).toEqual([0, 15]);
  });
});

describe("embedSegments", () => {
  it("is the whole text when there are no embeds", () => {
    expect(embedSegments("# Hi\n\ntext", O)).toEqual([{ md: "# Hi\n\ntext" }]);
  });

  it("splits Markdown around each embed", () => {
    expect(embedSegments("# Plan\n\n/docs/a\n\nMiddle\n\n/docs/b\n", O)).toEqual([
      { md: "# Plan\n\n" },
      { embed: "a" },
      { md: "\n\nMiddle\n\n" },
      { embed: "b" },
    ]);
  });

  it("gives each run the link reference definitions", () => {
    const md = "See [docs][d].\n\n/docs/a\n\nAnd [docs][d] again.\n\n[d]: https://example.com\n";
    const segs = embedSegments(md, O);
    expect(segs[0]).toEqual({ md: "See [docs][d].\n\n\n\n[d]: https://example.com" });
    expect(segs[1]).toEqual({ embed: "a" });
    expect((segs[2] as { md: string }).md.endsWith("[d]: https://example.com")).toBe(true);
  });
});

describe("insertEmbed", () => {
  const url = "https://clippr.test/docs/x";

  it("puts the link on a paragraph of its own", () => {
    expect(insertEmbed("", 0, 0, url)).toEqual({ from: 0, to: 0, insert: url, anchor: url.length });
    const mid = insertEmbed("one two", 4, 4, url);
    expect(mid.insert).toBe(`\n\n${url}\n\n`);
    expect(mid.anchor).toBe(4 + 2 + url.length);
  });

  it("adds only the blank lines that are missing", () => {
    expect(insertEmbed("one\n", 4, 4, url).insert).toBe(`\n${url}`);
    expect(insertEmbed("one\n\n\n\ntwo", 5, 5, url).insert).toBe(url);
    expect(insertEmbed("one\n\ntwo", 5, 5, url).insert).toBe(`${url}\n\n`);
  });

  it("replaces the selection", () => {
    const r = insertEmbed("a\n\nOLD\n\nb", 3, 6, url);
    const out = "a\n\nOLD\n\nb".slice(0, r.from) + r.insert + "a\n\nOLD\n\nb".slice(r.to);
    expect(out).toBe(`a\n\n${url}\n\nb`);
  });
});

describe("labels and links", () => {
  it("names each kind", () => {
    expect(embedKindLabel("markdown")).toBe("Markdown");
    expect(embedKindLabel("checklist")).toBe("Checklist");
    expect(embedKindLabel("sheet")).toBe("Sheet");
    expect(embedKindLabel("diagram")).toBe("Diagram");
    expect(embedKindLabel("unknown-lang")).toBe("unknown-lang");
  });

  it("builds a paste link that embeds back to its slug", () => {
    expect(embedSlug(pasteUrl("abc", O), O)).toBe("abc");
  });
});

describe("blockEmbedSlug", () => {
  it("is the slug when the block is only a paste link", () => {
    expect(blockEmbedSlug("https://clippr.test/docs/abc", O)).toBe("abc");
    expect(blockEmbedSlug("<https://clippr.test/docs/abc>\n", O)).toBe("abc");
  });

  it("is null for indented code, lists and blocks with more in them", () => {
    expect(blockEmbedSlug("    /docs/abc", O)).toBeNull();
    expect(blockEmbedSlug("- /docs/abc", O)).toBeNull();
    expect(blockEmbedSlug("intro\n\n/docs/abc", O)).toBeNull();
    expect(blockEmbedSlug("Read /docs/abc", O)).toBeNull();
  });
});
