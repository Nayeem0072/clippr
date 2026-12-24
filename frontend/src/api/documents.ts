import { apiFetch } from "./client";
import type { SecretLink } from "./links";
import { withPage, type PageMeta } from "./paging";

export interface Document {
  id: number;
  slug: string;
  title: string;
  content: string;
  language: string;
  highlighted_html: string | null;
  privacy: "public" | "group" | "private";
  group_id: number | null;
  owner_id: number;
  created_at: number;
  updated_at: number;
  /** The viewer may edit the title and content (owner, or group member on a group paste). */
  can_edit?: boolean;
  /** Checklist pastes: the viewer may tick items (owner, or group member on a group paste). */
  can_check?: boolean;
  /** The collection it's filed in, when the viewer can see that collection. */
  collection_id?: number | null;
  collection?: { id: number; name: string; group_id: number | null } | null;
  /** The paste's secret link. Always null for anyone but the owner. */
  link?: SecretLink | null;
}

export interface DocSummary {
  slug: string;
  title: string;
  language: string;
  privacy: string;
  group_id?: number | null;
  created_at: number;
  updated_at?: number;
}

export interface ShareTarget {
  id: number;
  handle: string;
  display_name: string | null;
}

export interface DocEditor {
  handle: string;
  display_name: string | null;
}

type DocWithOwner = Document & { owner: { handle: string; display_name: string | null } };

/** One saved version of a paste (version = its updated_at at the time). */
export interface RevisionSummary {
  version: number;
  title: string;
  created_at: number;
  size: number;
  /** null for a version from before history was kept. */
  editor: { handle: string; display_name: string | null } | null;
  current: boolean;
}

export interface DiffLine {
  type: "ctx" | "add" | "del";
  text: string;
  oldNo: number | null;
  newNo: number | null;
}

export interface RevisionDiff {
  added: number;
  removed: number;
  truncated: boolean;
  hunks: { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: DiffLine[] }[];
  title_changed: { from: string; to: string } | null;
}

export const docsApi = {
  create: (data: {
    title?: string;
    content: string;
    language?: string;
    privacy?: string;
    group_id?: number;
    collection_id?: number;
    /** Private pastes: also make a secret link, open for this many days. */
    link_days?: number;
    /** Diagram pastes only: SVG snapshot used for link-preview images. */
    preview_svg?: string;
    /** Create it empty (Mux quick create): the server ignores `content` and stores the kind's blank content. */
    blank?: boolean;
  }) =>
    apiFetch<{ slug: string; title: string; language: string; privacy: string; created_at: number }>(
      "/api/documents",
      { method: "POST", body: JSON.stringify(data) }
    ),

  /** countView: false loads without counting a view (Mux panes report one with `seen` on interaction). */
  get: (slug: string, opts: { countView?: boolean } = {}) =>
    apiFetch<{ doc: Document & { owner: { handle: string; display_name: string | null } } }>(
      `/api/documents/${slug}${opts.countView === false ? "?count_view=0" : ""}`
    ),

  /** "I looked at this": a view for the user's focus list, without loading the paste. */
  seen: (slug: string) => apiFetch<{ ok: true }>(`/api/documents/${slug}/seen`, { method: "POST" }),

  update: (
    slug: string,
    data: Partial<Pick<Document, "title" | "content" | "language" | "privacy" | "group_id">> & {
      /** Reject with 409 if the paste changed since this updated_at was loaded. */
      expected_updated_at?: number;
      /** Diagram pastes only: SVG snapshot used for link-preview images. */
      preview_svg?: string;
    }
  ) =>
    apiFetch<{ doc: Document }>(`/api/documents/${slug}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  /**
   * Cheap poll for open views: the paste only if it changed since `since` (its updated_at), plus
   * who else is editing it. Unlike `get`, it never counts a view.
   */
  latest: (slug: string, since: number) =>
    apiFetch<{ changed: boolean; doc?: DocWithOwner; editors: DocEditor[] }>(
      `/api/documents/${slug}/latest?since=${since}`
    ),

  /** Heartbeat from an open editor: "I'm editing this paste". */
  startEditing: (slug: string) =>
    apiFetch<{ ok: true }>(`/api/documents/${slug}/editing`, { method: "POST" }),

  /** The editor closed. `keepalive` lets it go through while the page is unloading. */
  stopEditing: (slug: string) =>
    apiFetch<{ ok: true }>(`/api/documents/${slug}/editing`, { method: "DELETE", keepalive: true }),

  /** Tick or untick one checklist item. 409 if that item changed elsewhere. */
  check: (slug: string, data: { index: number; checked: boolean; text: string }) =>
    apiFetch<{ doc: Document }>(`/api/documents/${slug}/check`, {
      method: "POST",
      body: JSON.stringify(data),
    }),

  /**
   * Change sheet cells (0-based) in one tab. `prev` is what each cell held before, `tab.name` the
   * tab's name as seen; 409 if either changed elsewhere.
   */
  cells: (
    slug: string,
    changes: { row: number; col: number; value: string; prev: string }[],
    tab?: { index: number; name: string }
  ) =>
    apiFetch<{ doc: Document }>(`/api/documents/${slug}/cells`, {
      method: "POST",
      body: JSON.stringify(tab ? { changes, sheet: tab.index, sheet_name: tab.name } : { changes }),
    }),

  /** File a paste in a collection, or take it out (null). Owner only; doesn't count as an edit. */
  setCollection: (slug: string, collectionId: number | null) =>
    apiFetch<{ collection_id: number | null; collection: Document["collection"] }>(
      `/api/documents/${slug}/collection`,
      { method: "PUT", body: JSON.stringify({ collection_id: collectionId }) }
    ),

  delete: (slug: string) =>
    apiFetch<{ ok: true }>(`/api/documents/${slug}`, { method: "DELETE" }),

  /** Version history, newest first. */
  revisions: (slug: string, page = 1, limit = 50) =>
    apiFetch<{ revisions: RevisionSummary[]; current_version: number; can_restore: boolean } & PageMeta>(
      withPage(`/api/documents/${slug}/revisions`, page, limit)
    ),

  /** One version plus a line diff from the version before it (or from `against`). */
  revision: (slug: string, version: number, against?: number) =>
    apiFetch<{
      revision: { version: number; title: string; content: string; language: string; created_at: number };
      against: number | null;
      diff: RevisionDiff;
    }>(`/api/documents/${slug}/revisions/${version}${against !== undefined ? `?against=${against}` : ""}`),

  /** Make an old version current again (saved as a new version). 409 if the paste changed since `expected_updated_at`. */
  restore: (slug: string, version: number, expected_updated_at: number) =>
    apiFetch<{ doc: Document }>(`/api/documents/${slug}/revisions/${version}/restore`, {
      method: "POST",
      body: JSON.stringify({ expected_updated_at }),
    }),

  /** The user's own pastes. sort: "created" (default) or "updated"; q filters by title or language. */
  list: (page = 1, limit = 20, opts: { sort?: "created" | "updated"; q?: string } = {}) => {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (opts.sort) params.set("sort", opts.sort);
    if (opts.q) params.set("q", opts.q);
    return apiFetch<{ docs: DocSummary[]; page: number; limit: number; total: number; has_more: boolean }>(
      `/api/documents?${params}`
    );
  },

  getShares: (slug: string, page = 1, limit = 50) =>
    apiFetch<{ shares: (ShareTarget & { shared_at: number })[] } & PageMeta>(withPage(`/api/documents/${slug}/shares`, page, limit)),

  addShare: (slug: string, handle_or_email: string) =>
    apiFetch<{ shared_with: ShareTarget }>(`/api/documents/${slug}/shares`, {
      method: "POST",
      body: JSON.stringify({ handle_or_email }),
    }),

  removeShare: (slug: string, userId: number) =>
    apiFetch<{ ok: true }>(`/api/documents/${slug}/shares/${userId}`, { method: "DELETE" }),
};
