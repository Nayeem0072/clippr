/**
 * Filters shared by every paste list (Library, Activities, Search, collections, group and profile
 * pages): `?kind=`, `?privacy=` and `?group=` (a group id). Each takes one value or several
 * separated by commas; values of one filter are ORed, different filters ANDed.
 *
 * SQL lists add `listFilterSql(f)` to their WHERE; lists built in memory use `matchesListFilter`.
 */

export const PASTE_KINDS = ["code", "markdown", "diagram", "checklist", "sheet"] as const;
export type PasteKind = (typeof PASTE_KINDS)[number];

export const PRIVACIES = ["public", "group", "private"] as const;
export type Privacy = (typeof PRIVACIES)[number];

export type ListFilter = { kinds: PasteKind[]; privacies: Privacy[]; groupIds: number[] };

export const NO_FILTER: ListFilter = { kinds: [], privacies: [], groupIds: [] };

/** Languages that are their own kind of paste; every other language is code. */
const SPECIAL_KINDS: PasteKind[] = ["markdown", "diagram", "checklist", "sheet"];

export function kindOf(language: string): PasteKind {
  return (SPECIAL_KINDS as string[]).includes(language) ? (language as PasteKind) : "code";
}

const list = (v: string | undefined) => (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);

/** Read the filters from a request's query. Unknown values are an error (400), not ignored. */
export function parseListFilter(query: (name: string) => string | undefined): ListFilter | { error: string } {
  const kinds = list(query("kind"));
  const bad = kinds.find((k) => !(PASTE_KINDS as readonly string[]).includes(k));
  if (bad) return { error: `kind must be one of ${PASTE_KINDS.join(", ")}` };
  const privacies = list(query("privacy"));
  if (privacies.some((p) => !(PRIVACIES as readonly string[]).includes(p)))
    return { error: `privacy must be one of ${PRIVACIES.join(", ")}` };
  const groups = list(query("group"));
  const groupIds = groups.map(Number);
  if (groupIds.some((g) => !Number.isInteger(g) || g <= 0)) return { error: "group must be a group id" };
  return { kinds: kinds as PasteKind[], privacies: privacies as Privacy[], groupIds: [...new Set(groupIds)] };
}

export function isFiltered(f: ListFilter): boolean {
  return f.kinds.length + f.privacies.length + f.groupIds.length > 0;
}

const marks = (n: number) => Array(n).fill("?").join(", ");

/**
 * The filters as SQL for a documents alias: `""` when there are none, else ` AND …` to append to a
 * WHERE, with its args in order.
 */
export function listFilterSql(f: ListFilter, alias = "d"): { sql: string; args: (string | number)[] } {
  const clauses: string[] = [];
  const args: (string | number)[] = [];
  if (f.kinds.length) {
    const parts: string[] = [];
    const special = f.kinds.filter((k) => k !== "code");
    if (special.length) {
      parts.push(`${alias}.language IN (${marks(special.length)})`);
      args.push(...special);
    }
    if (f.kinds.includes("code")) {
      parts.push(`${alias}.language NOT IN (${marks(SPECIAL_KINDS.length)})`);
      args.push(...SPECIAL_KINDS);
    }
    clauses.push(`(${parts.join(" OR ")})`);
  }
  if (f.privacies.length) {
    clauses.push(`${alias}.privacy IN (${marks(f.privacies.length)})`);
    args.push(...f.privacies);
  }
  if (f.groupIds.length) {
    // A paste belongs to a group only while it's a group paste.
    clauses.push(`(${alias}.privacy = 'group' AND ${alias}.group_id IN (${marks(f.groupIds.length)}))`);
    args.push(...f.groupIds);
  }
  return { sql: clauses.map((c) => ` AND ${c}`).join(""), args };
}

/** The same test as `listFilterSql`, for lists built in memory. */
export function matchesListFilter(
  doc: { language: string; privacy: string; group_id: number | null },
  f: ListFilter
): boolean {
  if (f.kinds.length && !f.kinds.includes(kindOf(doc.language))) return false;
  if (f.privacies.length && !(f.privacies as string[]).includes(doc.privacy)) return false;
  if (f.groupIds.length && !(doc.privacy === "group" && doc.group_id !== null && f.groupIds.includes(doc.group_id))) return false;
  return true;
}
