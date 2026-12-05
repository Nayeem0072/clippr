import { useQuery } from "@tanstack/react-query";
import { groupsApi } from "../../api/groups";
import { KIND_OPTIONS, PRIVACY_FILTER_OPTIONS, type ListFilterField } from "../../lib/listFilters";
import type { ListFiltersState } from "../../hooks/useListFilters";

const LABELS: Record<ListFilterField, string> = { kind: "Kind", privacy: "Visibility", group: "Group", author: "Author" };
const ANY: Record<ListFilterField, string> = { kind: "Any kind", privacy: "Any visibility", group: "Any group", author: "Any author" };

/**
 * The filter bar above a paste list: one compact select per field (from `useListFilters`), plus
 * Clear. A select that's set gets the accent. Groups come from your groups (`["my-groups"]`);
 * authors are given by the page (e.g. a group's members).
 */
export function ListFilters({
  state,
  authors,
  className = "",
}: {
  state: ListFiltersState;
  authors?: { handle: string; label?: string }[];
  className?: string;
}) {
  const { filter, set, clear, count, fields } = state;
  const wantsGroups = fields.includes("group");
  const { data: groupsData } = useQuery({
    queryKey: ["my-groups"],
    queryFn: () => groupsApi.list(),
    enabled: wantsGroups,
    staleTime: 60_000,
  });

  const options = (field: ListFilterField): { value: string; label: string }[] => {
    if (field === "kind") return [...KIND_OPTIONS];
    if (field === "privacy") return [...PRIVACY_FILTER_OPTIONS];
    if (field === "group") {
      const list = (groupsData?.groups ?? []).map((g) => ({ value: String(g.id), label: g.name }));
      // Keep a group from the URL selectable while the list loads (or if you've left it).
      if (filter.group && !list.some((g) => g.value === filter.group)) list.unshift({ value: filter.group, label: "This group" });
      return list;
    }
    const list = (authors ?? []).map((a) => ({ value: a.handle, label: a.label ?? `@${a.handle}` }));
    if (filter.author && !list.some((a) => a.value.toLowerCase() === filter.author.toLowerCase()))
      list.unshift({ value: filter.author, label: `@${filter.author}` });
    return list;
  };

  // Don't offer a group filter to someone with no groups, nor an author filter without authors.
  const shown = fields.filter((f) => {
    if (f === "group") return !!filter.group || (groupsData?.groups.length ?? 0) > 0;
    if (f === "author") return !!filter.author || (authors?.length ?? 0) > 1;
    return true;
  });
  if (!shown.length) return null;

  return (
    <div className={`list-filters ${className}`} role="group" aria-label="Filter the list">
      <span className="list-filters-label" aria-hidden="true">
        <svg width="13" height="13" viewBox="0 0 14 14" fill="none">
          <path d="M1.5 2.5h11L8.5 7.5v4l-3 1.5V7.5l-4-5z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
        </svg>
        Filter
      </span>
      {shown.map((field) => (
        <FilterSelect
          key={field}
          label={LABELS[field]}
          anyLabel={ANY[field]}
          value={filter[field]}
          options={options(field)}
          onChange={(v) => set(field, v)}
        />
      ))}
      {count > 0 && (
        <button type="button" className="list-filters-clear" onClick={clear}>
          Clear{count > 1 ? ` (${count})` : ""}
        </button>
      )}
    </div>
  );
}

/** One pill select of the filter bar; also used alone by lists with their own filters (Collections, Groups). */
export function FilterSelect({
  label,
  anyLabel,
  value,
  options,
  onChange,
}: {
  label: string;
  anyLabel: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <label className={`list-filter${value ? " on" : ""}`}>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{anyLabel}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
      <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
        <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </label>
  );
}
