import { describe, it, expect } from "bun:test";
import {
  EMPTY_FILTER,
  activeFilterCount,
  filterParams,
  kindOf,
  matchesListFilter,
  readListFilter,
  withFilterQuery,
  withListFilter,
  withoutListFilters,
} from "./listFilters";

const params = (s: string) => new URLSearchParams(s);

describe("readListFilter", () => {
  it("reads only the page's fields", () => {
    expect(readListFilter(params("kind=sheet&privacy=group&group=4"), ["kind"])).toEqual({ ...EMPTY_FILTER, kind: "sheet" });
    expect(readListFilter(params("kind=sheet&privacy=group&group=4"), ["kind", "privacy", "group"])).toEqual({
      kind: "sheet", privacy: "group", group: "4", author: "",
    });
  });

  it("drops values the server would reject", () => {
    expect(readListFilter(params("kind=video&privacy=secret&group=abc"), ["kind", "privacy", "group"])).toEqual(EMPTY_FILTER);
  });
});

describe("withListFilter / withoutListFilters", () => {
  it("sets and removes a filter, keeping the rest of the URL", () => {
    const p = withListFilter(params("view=shared"), "kind", "code");
    expect(p.toString()).toBe("view=shared&kind=code");
    expect(withListFilter(p, "kind", "").toString()).toBe("view=shared");
  });

  it("keeps privacy and group consistent", () => {
    expect(withListFilter(params("privacy=public"), "group", "3").toString()).toBe("group=3");
    expect(withListFilter(params("privacy=group"), "group", "3").toString()).toBe("privacy=group&group=3");
    expect(withListFilter(params("group=3"), "privacy", "private").toString()).toBe("privacy=private");
  });

  it("clears every filter but nothing else", () => {
    expect(withoutListFilters(params("view=saved&kind=code&privacy=group&group=1&author=kim")).toString()).toBe("view=saved");
  });
});

describe("filterParams / withFilterQuery / activeFilterCount", () => {
  const f = { ...EMPTY_FILTER, kind: "markdown", author: "kim" };
  it("only sends the set filters", () => {
    expect(filterParams(f)).toEqual({ kind: "markdown", author: "kim" });
    expect(activeFilterCount(f)).toBe(2);
    expect(activeFilterCount(EMPTY_FILTER)).toBe(0);
  });
  it("adds them to a path with or without a query", () => {
    expect(withFilterQuery("/api/focus", EMPTY_FILTER)).toBe("/api/focus");
    expect(withFilterQuery("/api/library?view=all", f)).toBe("/api/library?view=all&kind=markdown&author=kim");
  });
});

describe("kindOf / matchesListFilter", () => {
  it("treats ordinary languages as code", () => {
    expect(kindOf("python")).toBe("code");
    expect(kindOf("checklist")).toBe("checklist");
  });
  it("matches like the server", () => {
    const doc = { language: "python", privacy: "group", group_id: 2, owner_handle: "Kim" };
    expect(matchesListFilter(doc, { ...EMPTY_FILTER, kind: "code", group: "2", author: "@kim" })).toBe(true);
    expect(matchesListFilter(doc, { ...EMPTY_FILTER, kind: "sheet" })).toBe(false);
    expect(matchesListFilter(doc, { ...EMPTY_FILTER, group: "3" })).toBe(false);
    expect(matchesListFilter({ ...doc, privacy: "public" }, { ...EMPTY_FILTER, group: "2" })).toBe(false);
  });
});
