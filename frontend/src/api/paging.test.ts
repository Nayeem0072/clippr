import { describe, it, expect } from "bun:test";
import { fetchAllPages, nextPage, withPage } from "./paging";

describe("withPage", () => {
  it("adds page and limit, keeping the query", () => {
    expect(withPage("/api/groups", 2, 50)).toBe("/api/groups?page=2&limit=50");
    expect(withPage("/api/collections?group_id=3", 1)).toBe("/api/collections?group_id=3&page=1");
    expect(withPage("/api/x?page=9", 3)).toBe("/api/x?page=3");
  });
});

describe("nextPage", () => {
  it("is the next page while there are more", () => {
    expect(nextPage({ page: 2, limit: 10, total: 30, has_more: true })).toBe(3);
    expect(nextPage({ page: 3, limit: 10, total: 30, has_more: false })).toBeUndefined();
  });
});

describe("fetchAllPages", () => {
  it("walks pages until has_more is false", async () => {
    const data = [1, 2, 3, 4, 5];
    const calls: number[] = [];
    const fetchPage = async (page: number) => {
      calls.push(page);
      const items = data.slice((page - 1) * 2, page * 2);
      return { items, page, limit: 2, total: 5, has_more: page * 2 < 5 };
    };
    const r = await fetchAllPages(fetchPage, (p) => p.items);
    expect(r.items).toEqual(data);
    expect(r.first.page).toBe(1);
    expect(calls).toEqual([1, 2, 3]);
  });

  it("stops at maxPages", async () => {
    const r = await fetchAllPages(async (page) => ({ items: [page], page, limit: 1, total: 99, has_more: true }), (p) => p.items, 3);
    expect(r.items).toEqual([1, 2, 3]);
  });
});
