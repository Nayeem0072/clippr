import { db } from "../db/client.js";
import { viewableSql } from "./docAccess.js";
import { matchesListFilter, NO_FILTER, type ListFilter } from "./listFilters.js";

/**
 * The Library (/library): the user's own pastes, the pastes other people gave them and the ones
 * they saved. Four sources, merged per paste so each appears once:
 *
 * - **mine**: pastes the user owns (`at` = their `updated_at`)
 * - **sent**: `document_sends` to the user (public/group pastes, with an optional message and read state)
 * - **shared**: `document_shares` with the user (private pastes; no bell notification, but unread until opened)
 * - **saved**: `saved_pastes` of the user (any paste they can view, their own included)
 *
 * Pastes the user can no longer view drop out (`viewableSql`). A paste is unread while any send or
 * share of it to the user is unread; opening it marks those read (`markLibraryRead`).
 *
 * Tabs: **all** = own pastes plus saved ones, saved first (newest save first), then own pastes by
 * last change; **shared** = sends and shares, unread ones first; **unread** = unread sends only
 * (kept for the API and the badge count; the page shows them at the top of Shared);
 * **saved** = saved pastes.
 */

export type LibraryView = "all" | "unread" | "shared" | "saved";
export const LIBRARY_VIEWS: LibraryView[] = ["all", "unread", "shared", "saved"];

export type LibraryItem = {
  slug: string;
  title: string;
  language: string;
  privacy: string;
  group_id: number | null;
  owner_handle: string;
  owner_display: string | null;
  /** When it last arrived, was saved or (own pastes) changed: the newest of sent.at, shared.at, saved_at and updated_at. */
  at: number;
  /** The newest send of this paste to the user (several people may have sent it). */
  sent: { by_handle: string; by_display: string | null; message: string | null; at: number } | null;
  /** How many people sent it. */
  senders: number;
  shared: { by_handle: string; by_display: string | null; at: number } | null;
  saved_at: number | null;
  unread: boolean;
  /** The user owns this paste. */
  mine: boolean;
};

export type LibraryCounts = Record<LibraryView, number>;

type DocCols = {
  doc_id: number;
  slug: string;
  title: string;
  language: string;
  privacy: string;
  group_id: number | null;
  owner_handle: string;
  owner_display: string | null;
};

const DOC_COLS = `d.id AS doc_id, d.slug, d.title, d.language, d.privacy, d.group_id,
  o.handle AS owner_handle, o.display_name AS owner_display`;

/** Every library item of the user (viewable only), newest first. */
async function loadAll(userId: number): Promise<(LibraryItem & { search: string })[]> {
  const viewable = viewableSql("d");
  const sends = await db
    .query<DocCols & { at: number; message: string | null; read_at: number | null; by_handle: string; by_display: string | null }, [number, number, number, number]>(
      `SELECT ${DOC_COLS}, s.created_at AS at, s.message, s.read_at, u.handle AS by_handle, u.display_name AS by_display
         FROM document_sends s
         JOIN documents d ON d.id = s.doc_id
         JOIN users o ON o.id = d.owner_id
         JOIN users u ON u.id = s.sender_id
        WHERE s.recipient_id = ? AND ${viewable}
        ORDER BY s.created_at DESC`
    )
    .all(userId, userId, userId, userId);
  const shares = await db
    .query<DocCols & { at: number; read_at: number | null; by_handle: string; by_display: string | null }, [number, number, number, number]>(
      `SELECT ${DOC_COLS}, sh.created_at AS at, sh.read_at, u.handle AS by_handle, u.display_name AS by_display
         FROM document_shares sh
         JOIN documents d ON d.id = sh.doc_id
         JOIN users o ON o.id = d.owner_id
         JOIN users u ON u.id = sh.shared_by
        WHERE sh.user_id = ? AND ${viewable}`
    )
    .all(userId, userId, userId, userId);
  const saved = await db
    .query<DocCols & { at: number }, [number, number, number, number]>(
      `SELECT ${DOC_COLS}, sp.saved_at AS at
         FROM saved_pastes sp
         JOIN documents d ON d.id = sp.doc_id
         JOIN users o ON o.id = d.owner_id
        WHERE sp.user_id = ? AND ${viewable}`
    )
    .all(userId, userId, userId, userId);
  // Your own pastes: you can always view them, so no viewableSql.
  const owned = await db
    .query<DocCols & { at: number }, [number]>(
      `SELECT ${DOC_COLS}, COALESCE(d.updated_at, d.created_at) AS at
         FROM documents d
         JOIN users o ON o.id = d.owner_id
        WHERE d.owner_id = ?`
    )
    .all(userId);

  const byDoc = new Map<number, LibraryItem & { search: string }>();
  const item = (r: DocCols) => {
    let it = byDoc.get(r.doc_id);
    if (!it) {
      it = {
        slug: r.slug, title: r.title, language: r.language, privacy: r.privacy, group_id: r.group_id,
        owner_handle: r.owner_handle, owner_display: r.owner_display,
        at: 0, sent: null, senders: 0, shared: null, saved_at: null, unread: false, mine: false,
        search: `${r.title}\n${r.owner_handle}`.toLowerCase(),
      };
      byDoc.set(r.doc_id, it);
    }
    return it;
  };

  for (const s of sends) {
    const it = item(s);
    it.senders++;
    if (!it.sent) it.sent = { by_handle: s.by_handle, by_display: s.by_display, message: s.message, at: s.at }; // newest first
    if (s.read_at === null) it.unread = true;
    it.at = Math.max(it.at, s.at);
    it.search += `\n${s.by_handle}`.toLowerCase();
  }
  for (const s of shares) {
    const it = item(s);
    it.shared = { by_handle: s.by_handle, by_display: s.by_display, at: s.at };
    if (s.read_at === null) it.unread = true;
    it.at = Math.max(it.at, s.at);
    it.search += `\n${s.by_handle}`.toLowerCase();
  }
  for (const s of saved) {
    const it = item(s);
    it.saved_at = s.at;
    it.at = Math.max(it.at, s.at);
  }
  for (const s of owned) {
    const it = item(s);
    it.mine = true;
    it.at = Math.max(it.at, s.at);
  }

  return [...byDoc.values()].sort((a, b) => b.at - a.at || a.slug.localeCompare(b.slug));
}

export function inView(item: LibraryItem, view: LibraryView): boolean {
  if (view === "unread") return item.unread;
  if (view === "shared") return !!(item.sent || item.shared);
  if (view === "saved") return item.saved_at !== null;
  return item.mine || item.saved_at !== null;
}

/** The All tab's order: saved pastes first (newest save first), then the rest by `at`. */
function allOrder(a: LibraryItem, b: LibraryItem): number {
  if ((a.saved_at !== null) !== (b.saved_at !== null)) return a.saved_at !== null ? -1 : 1;
  if (a.saved_at !== null && b.saved_at !== null && a.saved_at !== b.saved_at) return b.saved_at - a.saved_at;
  return b.at - a.at || a.slug.localeCompare(b.slug);
}

/** The Shared tab's order: unread first, then newest first (`at`). */
function sharedOrder(a: LibraryItem, b: LibraryItem): number {
  if (a.unread !== b.unread) return a.unread ? -1 : 1;
  return b.at - a.at || a.slug.localeCompare(b.slug);
}

/**
 * One page of the user's library for a tab, filtered by `q` (title, owner or sender handle,
 * case-insensitive) and `filter` (kind, privacy, group). `counts` are per tab and ignore both.
 */
export async function getLibrary(
  userId: number,
  opts: { view?: LibraryView; q?: string; filter?: ListFilter; page?: number; limit?: number } = {}
): Promise<{ items: LibraryItem[]; counts: LibraryCounts; total: number; page: number; limit: number; has_more: boolean }> {
  const view = opts.view ?? "all";
  const page = Math.max(1, Math.floor(opts.page ?? 1));
  const limit = Math.max(1, Math.min(Math.floor(opts.limit ?? 30), 100));
  const q = opts.q?.trim().toLowerCase().replace(/^@/, "") || null;

  const all = await loadAll(userId);
  const counts = Object.fromEntries(LIBRARY_VIEWS.map((v) => [v, all.filter((i) => inView(i, v)).length])) as LibraryCounts;
  const filter = opts.filter ?? NO_FILTER;
  const matching = all.filter((i) => inView(i, view) && (!q || i.search.includes(q)) && matchesListFilter(i, filter));
  if (view === "all") matching.sort(allOrder);
  else if (view === "shared") matching.sort(sharedOrder);
  const offset = (page - 1) * limit;
  const items = matching.slice(offset, offset + limit).map(({ search: _search, ...i }) => i);
  return { items, counts, total: matching.length, page, limit, has_more: offset + items.length < matching.length };
}

/** Pastes in the user's library with an unread send or share (for the nav badge). */
export async function libraryUnreadCount(userId: number): Promise<number> {
  const row = await db
    .query<{ cnt: number }, [number, number, number, number, number]>(
      `SELECT COUNT(*) AS cnt FROM documents d
        WHERE d.id IN (
                SELECT doc_id FROM document_sends WHERE recipient_id = ? AND read_at IS NULL
                UNION
                SELECT doc_id FROM document_shares WHERE user_id = ? AND read_at IS NULL
              )
          AND ${viewableSql("d")}`
    )
    .get(userId, userId, userId, userId, userId);
  return row?.cnt ?? 0;
}

/** The user opened this paste: every send and share of it to them is now read. */
export async function markLibraryRead(userId: number, docId: number): Promise<void> {
  await db
    .prepare("UPDATE document_sends SET read_at = unixepoch() WHERE recipient_id = ? AND doc_id = ? AND read_at IS NULL")
    .run(userId, docId);
  await db
    .prepare("UPDATE document_shares SET read_at = unixepoch() WHERE user_id = ? AND doc_id = ? AND read_at IS NULL")
    .run(userId, docId);
}

/** "Mark all read" in the Library: sends and shares (the bell's other notifications are left alone). */
export async function markAllLibraryRead(userId: number): Promise<number> {
  const sends = await db
    .prepare("UPDATE document_sends SET read_at = unixepoch() WHERE recipient_id = ? AND read_at IS NULL")
    .run(userId);
  const shares = await db
    .prepare("UPDATE document_shares SET read_at = unixepoch() WHERE user_id = ? AND read_at IS NULL")
    .run(userId);
  return sends.changes + shares.changes;
}
