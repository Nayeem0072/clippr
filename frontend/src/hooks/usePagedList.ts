import { useMemo } from "react";
import { useInfiniteQuery, type QueryKey } from "@tanstack/react-query";
import { nextPage, type PageMeta } from "../api/paging";

/**
 * A paginated list (useInfiniteQuery): `items` is every page loaded so far, `first` the first
 * page (for fields besides the list, like `total` or permissions). Pair with <LoadMore />.
 */
export function usePagedList<P extends PageMeta, T>(opts: {
  queryKey: QueryKey;
  fetchPage: (page: number) => Promise<P>;
  items: (page: P) => T[];
  enabled?: boolean;
  staleTime?: number;
  refetchInterval?: number;
  refetchOnWindowFocus?: boolean;
  keepPrevious?: boolean;
}) {
  const q = useInfiniteQuery({
    queryKey: opts.queryKey,
    queryFn: ({ pageParam }) => opts.fetchPage(pageParam),
    initialPageParam: 1,
    getNextPageParam: nextPage,
    enabled: opts.enabled,
    staleTime: opts.staleTime,
    refetchInterval: opts.refetchInterval,
    refetchOnWindowFocus: opts.refetchOnWindowFocus,
    placeholderData: opts.keepPrevious ? (prev) => prev : undefined,
  });
  const pages = q.data?.pages;
  // Stable between renders until the data changes, so effects and memos can depend on it.
  const items = useMemo(() => (pages ?? []).flatMap(opts.items), [pages]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    ...q,
    items,
    first: pages?.[0] as P | undefined,
    total: pages?.[0]?.total,
  };
}
