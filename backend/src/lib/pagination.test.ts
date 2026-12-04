import { describe, it, expect } from "bun:test";
import { pageMeta, pageParams, slicePage } from "./pagination.js";

const q = (o: Record<string, string>) => (k: string) => o[k];
const opts = { defaultLimit: 20, maxLimit: 100 };

describe("pageParams", () => {
  it("defaults, clamps and ignores garbage", () => {
    expect(pageParams(q({}), opts)).toEqual({ page: 1, limit: 20, offset: 0 });
    expect(pageParams(q({ page: "3", limit: "10" }), opts)).toEqual({ page: 3, limit: 10, offset: 20 });
    expect(pageParams(q({ page: "0", limit: "500" }), opts)).toEqual({ page: 1, limit: 100, offset: 0 });
    expect(pageParams(q({ page: "-2", limit: "-5" }), opts)).toEqual({ page: 1, limit: 1, offset: 0 });
    expect(pageParams(q({ page: "abc", limit: "xyz" }), opts)).toEqual({ page: 1, limit: 20, offset: 0 });
    expect(pageParams(q({ page: "2.7", limit: "5.9" }), opts)).toEqual({ page: 2, limit: 5, offset: 5 });
  });
});

describe("slicePage / pageMeta", () => {
  it("slices and says whether more follow", () => {
    const all = [1, 2, 3, 4, 5];
    expect(slicePage(all, { page: 1, limit: 2, offset: 0 })).toEqual({ items: [1, 2], meta: { page: 1, limit: 2, total: 5, has_more: true } });
    expect(slicePage(all, { page: 3, limit: 2, offset: 4 })).toEqual({ items: [5], meta: { page: 3, limit: 2, total: 5, has_more: false } });
    expect(slicePage(all, { page: 9, limit: 2, offset: 16 }).items).toEqual([]);
    expect(pageMeta({ page: 1, limit: 10, offset: 0 }, 0, 0)).toEqual({ page: 1, limit: 10, total: 0, has_more: false });
  });
});
