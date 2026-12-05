import { db } from "../db/client.js";
import { listFilterSql, type ListFilter } from "./listFilters.js";

/**
 * Full-text search over pastes the viewer may see (public, own, their groups', shared with them).
 * Shared by GET /api/search and the MCP `search` tool.
 */
export type SearchOptions = {
  q: string;
  userId: number | null;
  /** Group slug. */
  org?: string;
  lang?: string;
  /** Only pastes filed in this collection (the caller checks it may view the collection). */
  collectionId?: number;
  /** Only the viewer's own pastes. */
  mine?: boolean;
  /** Kind, privacy and group filters (lib/listFilters.ts). */
  filter?: ListFilter;
  page?: number;
  limit?: number;
};

export type SearchResult = {
  slug: string;
  title: string;
  language: string;
  privacy: string;
  group_id: number | null;
  created_at: number;
  updated_at: number;
  owner_handle: string;
  owner_display_name: string | null;
  excerpt: string;
};

export async function searchDocs(opts: SearchOptions) {
  const page = Math.max(1, Math.floor(opts.page ?? 1) || 1);
  const limit = Math.max(1, Math.min(Math.floor(opts.limit ?? 20) || 20, 50));
  const offset = (page - 1) * limit;
  const me = opts.userId;

  // Sanitize FTS5 query — remove special chars, add prefix wildcard
  const sanitized = opts.q.replace(/['"*\[\]()^~:{}+\-]/g, " ").trim().split(/\s+/).filter(Boolean).join(" ") + "*";

  const params: (string | number)[] = [sanitized];
  const filters: string[] = [];

  const privacyClauses: string[] = ["d.privacy = 'public'"];
  if (me) {
    privacyClauses.push("d.owner_id = ?");
    privacyClauses.push("(d.privacy = 'group' AND d.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?))");
    privacyClauses.push("d.id IN (SELECT doc_id FROM document_shares WHERE user_id = ?)");
    params.push(me, me, me);
  }
  filters.push(`(${privacyClauses.join(" OR ")})`);

  if (opts.org) {
    const orgRow = await db.query<{ id: number }, [string]>("SELECT id FROM groups WHERE slug = ?").get(opts.org);
    if (orgRow) {
      filters.push("d.group_id = ?");
      params.push(orgRow.id);
    }
  }
  if (opts.lang) {
    filters.push("d.language = ?");
    params.push(opts.lang);
  }
  if (opts.collectionId !== undefined) {
    filters.push("d.collection_id = ?");
    params.push(opts.collectionId);
  }
  if (opts.mine) {
    if (!me) return { results: [] as SearchResult[], total: 0, page, limit, has_more: false };
    filters.push("d.owner_id = ?");
    params.push(me);
  }

  if (opts.filter) {
    const f = listFilterSql(opts.filter);
    if (f.sql) {
      filters.push(`(1${f.sql})`);
      params.push(...f.args);
    }
  }

  const where = filters.map((f) => `AND ${f}`).join("\n      ");
  const sql = `
    SELECT
      d.slug, d.title, d.language, d.privacy, d.group_id, d.created_at, d.updated_at,
      u.handle as owner_handle, u.display_name as owner_display_name,
      snippet(documents_fts, 2, '<mark>', '</mark>', '...', 20) as excerpt
    FROM documents_fts
    JOIN documents d ON documents_fts.rowid = d.id
    JOIN users u ON d.owner_id = u.id
    WHERE documents_fts MATCH ?
      ${where}
    ORDER BY rank
    LIMIT ${limit} OFFSET ${offset}
  `;
  const countSql = `
    SELECT COUNT(*) as cnt
    FROM documents_fts
    JOIN documents d ON documents_fts.rowid = d.id
    WHERE documents_fts MATCH ?
      ${where}
  `;

  try {
    const results = await db.query<SearchResult>(sql).all(...params);
    const cnt = (await db.query<{ cnt: number }>(countSql).get(...params))?.cnt ?? 0;
    return { results, total: cnt, page, limit, has_more: offset + results.length < cnt };
  } catch (err: any) {
    // FTS5 syntax error (e.g. bad query) → return empty
    if (err?.message?.includes("fts5")) return { results: [] as SearchResult[], total: 0, page, limit, has_more: false };
    throw err;
  }
}
