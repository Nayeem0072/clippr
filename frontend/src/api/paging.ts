/**
 * Every list endpoint is paginated: `?page=` (1-based) and `?limit=` in; the list plus `page`,
 * `limit`, `total` and `has_more` out (backend/src/lib/pagination.ts).
 */
export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  has_more: boolean;
}

/** `path` with page/limit added to its query string. */
export function withPage(path: string, page = 1, limit?: number): string {
  const [base, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  params.set("page", String(page));
  if (limit !== undefined) params.set("limit", String(limit));
  return `${base}?${params}`;
}

/** The next page number for useInfiniteQuery's getNextPageParam (undefined at the end). */
export const nextPage = (last: PageMeta): number | undefined => (last.has_more ? last.page + 1 : undefined);

/**
 * Every page of a list, for pickers that need the whole set (your collections, your groups).
 * Stops after `maxPages` pages as a safety net.
 */
export async function fetchAllPages<P extends PageMeta, T>(
  fetchPage: (page: number) => Promise<P>,
  items: (p: P) => T[],
  maxPages = 50
): Promise<{ first: P; items: T[] }> {
  const first = await fetchPage(1);
  const all = [...items(first)];
  let last = first;
  for (let page = 2; last.has_more && page <= maxPages; page++) {
    last = await fetchPage(page);
    all.push(...items(last));
  }
  return { first, items: all };
}
