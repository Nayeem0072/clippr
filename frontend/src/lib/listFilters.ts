/**
 * Filters for paste lists (Library, Activities, Search, collection, group and profile pages):
 * kind, privacy, group and (group page) author. They live in the page's URL (`?kind=`,
 * `?privacy=`, `?group=`, `?author=`) so a filtered list can be shared or reloaded, and are sent
 * as the same query params to the list endpoint (backend/src/lib/listFilters.ts).
 */

export type ListFilterField = "kind" | "privacy" | "group" | "author";
export type ListFilter = Record<ListFilterField, string>;

export const LIST_FILTER_FIELDS: ListFilterField[] = ["kind", "privacy", "group", "author"];
export const EMPTY_FILTER: ListFilter = { kind: "", privacy: "", group: "", author: "" };

export const KIND_OPTIONS = [
  { value: "code", label: "Code" },
  { value: "markdown", label: "Markdown" },
  { value: "diagram", label: "Diagrams" },
  { value: "checklist", label: "Checklists" },
  { value: "sheet", label: "Sheets" },
] as const;

export const PRIVACY_FILTER_OPTIONS = [
  { value: "public", label: "Public" },
  { value: "group", label: "Group" },
  { value: "private", label: "Private" },
] as const;

const SPECIAL = ["markdown", "diagram", "checklist", "sheet"];

/** A paste's kind from its language (every ordinary language is code). */
export function kindOf(language: string): string {
  return SPECIAL.includes(language) ? language : "code";
}

/** The filters of `fields` in a URL's params (others, and unknown values, read as unset). */
export function readListFilter(params: URLSearchParams, fields: ListFilterField[]): ListFilter {
  const f = { ...EMPTY_FILTER };
  for (const field of fields) f[field] = params.get(field)?.trim() ?? "";
  if (f.kind && !KIND_OPTIONS.some((o) => o.value === f.kind)) f.kind = "";
  if (f.privacy && !PRIVACY_FILTER_OPTIONS.some((o) => o.value === f.privacy)) f.privacy = "";
  if (f.group && !/^\d+$/.test(f.group)) f.group = "";
  return f;
}

/** `params` with one filter changed (empty removes it). */
export function withListFilter(params: URLSearchParams, field: ListFilterField, value: string): URLSearchParams {
  const next = new URLSearchParams(params);
  if (value) next.set(field, value);
  else next.delete(field);
  // A group is only for group pastes: picking one implies privacy = group, so drop a clash.
  if (field === "group" && value && next.get("privacy") && next.get("privacy") !== "group") next.delete("privacy");
  if (field === "privacy" && value && value !== "group") next.delete("group");
  return next;
}

/** `params` with every filter removed (the rest of the URL, like ?view=, stays). */
export function withoutListFilters(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params);
  for (const field of LIST_FILTER_FIELDS) next.delete(field);
  return next;
}

/** How many filters are set. */
export function activeFilterCount(f: ListFilter): number {
  return LIST_FILTER_FIELDS.filter((k) => !!f[k]).length;
}

/** The set filters as query params for an API call. */
export function filterParams(f: ListFilter): Record<string, string> {
  return Object.fromEntries(LIST_FILTER_FIELDS.filter((k) => f[k]).map((k) => [k, f[k]]));
}

/** `path` with the set filters added to its query string. */
export function withFilterQuery(path: string, f: ListFilter): string {
  const extra = filterParams(f);
  if (!Object.keys(extra).length) return path;
  const [base, query = ""] = path.split("?");
  const params = new URLSearchParams(query);
  for (const [k, v] of Object.entries(extra)) params.set(k, v);
  return `${base}?${params}`;
}

/** The same test the server runs, for lists filtered in the browser. */
export function matchesListFilter(
  doc: { language: string; privacy?: string; group_id?: number | null; owner_handle?: string },
  f: ListFilter
): boolean {
  if (f.kind && kindOf(doc.language) !== f.kind) return false;
  if (f.privacy && doc.privacy !== f.privacy) return false;
  if (f.group && !(doc.privacy === "group" && String(doc.group_id) === f.group)) return false;
  if (f.author && doc.owner_handle?.toLowerCase() !== f.author.replace(/^@/, "").toLowerCase()) return false;
  return true;
}
