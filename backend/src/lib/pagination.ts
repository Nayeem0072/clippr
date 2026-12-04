/**
 * Pagination shared by every list endpoint: `?page=` (1-based) and `?limit=` in, and the list plus
 * `page`, `limit`, `total` and `has_more` out (the list keeps its usual key, e.g. `comments`).
 *
 * Lists come from SQL (`LIMIT ? OFFSET ?` with `p.limit, p.offset` and a COUNT for `total`) or, when
 * they're built in memory (merged, threaded or scored lists), from `slicePage`.
 */

import { db } from "../db/client.js";

export type PageParams = { page: number; limit: number; offset: number };
export type PageMeta = { page: number; limit: number; total: number; has_more: boolean };

/** Read `page` and `limit` (garbage → defaults; limit clamped to 1..max). */
export function pageParams(
  query: (name: string) => string | undefined,
  opts: { defaultLimit: number; maxLimit: number }
): PageParams {
  const rawPage = Number(query("page") ?? 1);
  const rawLimit = Number(query("limit") ?? opts.defaultLimit);
  const page = Number.isFinite(rawPage) ? Math.max(1, Math.floor(rawPage)) : 1;
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(Math.floor(rawLimit), opts.maxLimit)) : opts.defaultLimit;
  return { page, limit, offset: (page - 1) * limit };
}

/** The meta for one page of `count` items out of `total`. */
export function pageMeta(p: PageParams, count: number, total: number): PageMeta {
  return { page: p.page, limit: p.limit, total, has_more: p.offset + count < total };
}

/** One page of a list already in memory. */
export function slicePage<T>(all: T[], p: PageParams): { items: T[]; meta: PageMeta } {
  const items = all.slice(p.offset, p.offset + p.limit);
  return { items, meta: pageMeta(p, items.length, all.length) };
}

/**
 * One page of a SQL list: `sql` (with its ORDER BY, no LIMIT) runs with `LIMIT ? OFFSET ?` appended.
 * `total` comes from a COUNT over the same query, skipped when this page shows where the list ends.
 */
export async function pagedQuery<T>(sql: string, args: unknown[], p: PageParams): Promise<{ items: T[]; meta: PageMeta }> {
  const items = await db.query<T, unknown[]>(`${sql}\n LIMIT ? OFFSET ?`).all(...args, p.limit, p.offset);
  const endInSight = items.length < p.limit && (items.length > 0 || p.offset === 0);
  const total = endInSight
    ? p.offset + items.length
    : (await db.query<{ n: number }, unknown[]>(`SELECT COUNT(*) AS n FROM (${sql})`).get(...args))!.n;
  return { items, meta: pageMeta(p, items.length, total) };
}
