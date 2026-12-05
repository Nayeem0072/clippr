import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import {
  activeFilterCount,
  readListFilter,
  withListFilter,
  withoutListFilters,
  type ListFilterField,
} from "../lib/listFilters";

/**
 * A page's list filters, kept in its URL (`?kind=`, `?privacy=`, `?group=`, `?author=`).
 * Only `fields` are read, so a stray param for a filter the page doesn't offer has no effect.
 */
export function useListFilters(fields: ListFilterField[]) {
  const [params, setParams] = useSearchParams();
  const key = fields.join(",");
  const filter = useMemo(() => readListFilter(params, fields), [params, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = useCallback(
    (field: ListFilterField, value: string) => setParams((p) => withListFilter(p, field, value), { replace: true }),
    [setParams]
  );
  const clear = useCallback(() => setParams((p) => withoutListFilters(p), { replace: true }), [setParams]);
  return { filter, set, clear, count: activeFilterCount(filter), fields };
}

export type ListFiltersState = ReturnType<typeof useListFilters>;
