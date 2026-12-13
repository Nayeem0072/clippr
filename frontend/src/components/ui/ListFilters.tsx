import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { groupsApi } from "../../api/groups";
import { KIND_OPTIONS, PRIVACY_FILTER_OPTIONS, type ListFilterField } from "../../lib/listFilters";
import type { ListFiltersState } from "../../hooks/useListFilters";

const LABELS: Record<ListFilterField, string> = { kind: "Kind", privacy: "Visibility", group: "Group", author: "Author" };

type Option = { value: string; label: string };

/**
 * A funnel button that opens a small card with the list's filters (like the activity note on
 * Activities). Put it right of the list's text filter, or at the end of the list's heading.
 * The button shows how many filters are set. Escape, a click outside or the button closes it.
 */
export function FilterPopover({
  count,
  onClear,
  children,
  label = "Filters",
}: {
  count: number;
  onClear: () => void;
  children: ReactNode;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  // The card hangs from the button's right edge; when the button sits near the left of the
  // screen (e.g. first in a row on a phone) that would push it off-screen, so shift it back in.
  const [shift, setShift] = useState(0);

  useLayoutEffect(() => {
    if (!open) {
      setShift(0);
      return;
    }
    const place = () => {
      const panel = panelRef.current;
      if (!panel) return;
      const margin = 12;
      const prev = Number(panel.dataset.shift || 0);
      const r = panel.getBoundingClientRect();
      const left = r.left - prev;
      const right = r.right - prev;
      let next = 0;
      if (left < margin) next = margin - left;
      else if (right > window.innerWidth - margin) next = window.innerWidth - margin - right;
      panel.dataset.shift = String(next);
      setShift(next);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className={`filter-pop-wrap${open ? " open" : ""}`}>
      <button
        ref={buttonRef}
        type="button"
        className={`filter-pop-btn${count ? " on" : ""}`}
        aria-label={count ? `${label} (${count} on)` : label}
        aria-expanded={open}
        aria-controls={panelId}
        title={label}
        onClick={() => setOpen((o) => !o)}
      >
        <svg width="15" height="15" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path d="M1.5 2.5h11L8.5 7.5v4l-3 1.5V7.5l-4-5z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
        </svg>
        {count > 0 && <span className="filter-pop-count" aria-hidden="true">{count}</span>}
      </button>
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label={label}
          className="filter-pop"
          style={shift ? { right: -shift } : undefined}
        >
          <div className="filter-pop-head">
            <span className="filter-pop-title">{label}</span>
            {count > 0 && (
              <button type="button" className="filter-pop-clear" onClick={onClear}>Clear all</button>
            )}
          </div>
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * One filter inside the card: a row of chips (Any first), or a select when there are many choices
 * (groups, authors).
 */
export function FilterField({
  label,
  anyLabel = "Any",
  value,
  options,
  onChange,
}: {
  label: string;
  anyLabel?: string;
  value: string;
  options: Option[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  if (options.length > 5) {
    return (
      <div className="filter-pop-field">
        <label htmlFor={id} className="filter-pop-label">{label}</label>
        <select id={id} className="pp-input filter-pop-select" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">{anyLabel}</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </div>
    );
  }
  return (
    <div className="filter-pop-field" role="radiogroup" aria-labelledby={id}>
      <span id={id} className="filter-pop-label">{label}</span>
      <div className="filter-pop-chips">
        {[{ value: "", label: anyLabel }, ...options].map((o) => (
          <button
            key={o.value || "any"}
            type="button"
            role="radio"
            aria-checked={value === o.value}
            className={`filter-chip${value === o.value ? " on" : ""}`}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * The filter button for a paste list (`useListFilters`): kind, visibility, group and author, as the
 * page offers them. Groups come from your groups (`["my-groups"]`); authors are given by the page.
 */
export function ListFilters({
  state,
  authors,
}: {
  state: ListFiltersState;
  authors?: { handle: string; label?: string }[];
}) {
  const { filter, set, clear, count, fields } = state;
  const { data: groupsData } = useQuery({
    queryKey: ["my-groups"],
    queryFn: () => groupsApi.list(),
    enabled: fields.includes("group"),
    staleTime: 60_000,
  });

  const options = (field: ListFilterField): Option[] => {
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

  // No group filter for someone with no groups, no author filter without other authors.
  const shown = fields.filter((f) => {
    if (f === "group") return !!filter.group || (groupsData?.groups.length ?? 0) > 0;
    if (f === "author") return !!filter.author || (authors?.length ?? 0) > 1;
    return true;
  });

  return (
    <FilterPopover
      count={count}
      onClear={clear}
    >
      {shown.map((field) => (
        <FilterField
          key={field}
          label={LABELS[field]}
          anyLabel={field === "group" ? "Any group" : field === "author" ? "Anyone" : "Any"}
          value={filter[field]}
          options={options(field)}
          onChange={(v) => set(field, v)}
        />
      ))}
    </FilterPopover>
  );
}
