import { db } from "../db/client.js";
import type { Collection, Document } from "../types/index.js";
import { pagedQuery, type PageParams } from "./pagination.js";
import { listFilterSql, NO_FILTER, type ListFilter } from "./listFilters.js";

export const MAX_COLLECTION_NAME = 60;

export function validateCollectionName(name: unknown): { ok: true; name: string } | { ok: false; error: string } {
  if (typeof name !== "string" || !name.trim()) return { ok: false, error: "name is required" };
  const trimmed = name.trim();
  if (trimmed.length > MAX_COLLECTION_NAME) {
    return { ok: false, error: `name must be at most ${MAX_COLLECTION_NAME} characters` };
  }
  return { ok: true, name: trimmed };
}

export async function getCollection(id: unknown): Promise<Collection | null> {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return null;
  return (await db.query<Collection, [number]>("SELECT * FROM collections WHERE id = ?").get(n)) ?? null;
}

async function groupRole(groupId: number, userId: number): Promise<string | null> {
  const row = await db
    .query<{ role: string }, [number, number]>("SELECT role FROM group_members WHERE group_id = ? AND user_id = ?")
    .get(groupId, userId);
  return row?.role ?? null;
}

/** Personal collections are the owner's alone; group collections are visible to every member. */
export async function canViewCollection(col: Collection, userId: number | null): Promise<boolean> {
  if (!userId) return false;
  if (col.group_id === null) return col.owner_id === userId;
  return (await groupRole(col.group_id, userId)) !== null;
}

/** Rename / delete: the creator, or (group collections) a group owner or admin. */
export async function canManageCollection(col: Collection, userId: number): Promise<boolean> {
  if (col.group_id === null) return col.owner_id === userId;
  const role = await groupRole(col.group_id, userId);
  if (!role) return false;
  return col.owner_id === userId || role === "owner" || role === "admin";
}

/**
 * Whether `userId` may put `doc` in `col`. Only a paste's owner files it. A personal collection
 * takes any of its owner's pastes; a group collection takes the member's own group pastes for
 * that group.
 */
export async function canFileInCollection(
  col: Collection,
  doc: Pick<Document, "owner_id" | "privacy" | "group_id">,
  userId: number
): Promise<{ ok: true } | { ok: false; status: 400 | 403; error: string }> {
  if (doc.owner_id !== userId) return { ok: false, status: 403, error: "Forbidden" };
  if (col.group_id === null) {
    return col.owner_id === userId ? { ok: true } : { ok: false, status: 403, error: "Forbidden" };
  }
  if ((await groupRole(col.group_id, userId)) === null) return { ok: false, status: 403, error: "Forbidden" };
  if (doc.privacy !== "group" || Number(doc.group_id) !== col.group_id) {
    return { ok: false, status: 400, error: "Only this group's pastes can go in a group collection" };
  }
  return { ok: true };
}

/** Whether a paste with these settings still belongs in `col` (used when privacy/group change). */
export function stillFits(col: Collection, doc: Pick<Document, "privacy" | "group_id">): boolean {
  if (col.group_id === null) return true;
  return doc.privacy === "group" && Number(doc.group_id) === col.group_id;
}

export type VisibleCollection = {
  id: number;
  name: string;
  owner_id: number;
  group_id: number | null;
  group_slug: string | null;
  group_name: string | null;
  doc_count: number;
  created_at: number;
  updated_at: number;
};

/** Every collection the user can see: their personal ones, then their groups', by name. */
export async function listVisibleCollections(userId: number): Promise<VisibleCollection[]> {
  return db
    .query<VisibleCollection, [number, number]>(
      `SELECT c.id, c.name, c.owner_id, c.group_id, c.created_at, c.updated_at,
              g.slug AS group_slug, g.name AS group_name,
              (SELECT COUNT(*) FROM documents d WHERE d.collection_id = c.id) AS doc_count
       FROM collections c
       LEFT JOIN groups g         ON g.id = c.group_id
       LEFT JOIN group_members gm ON gm.group_id = c.group_id AND gm.user_id = ?
       WHERE ((c.group_id IS NULL AND c.owner_id = ?) OR (c.group_id IS NOT NULL AND gm.user_id IS NOT NULL))
       ORDER BY c.group_id IS NOT NULL, g.name COLLATE NOCASE, c.name COLLATE NOCASE`
    )
    .all(userId, userId);
}

export type CollectionDoc = {
  slug: string; title: string; language: string; privacy: string; group_id: number | null;
  view_count: number; created_at: number; updated_at: number; owner_id: number;
  owner_handle: string; owner_display: string | null;
};

/** The pastes in a collection that `userId` may see, most recently updated first. */
export async function listCollectionDocs(collectionId: number, userId: number): Promise<CollectionDoc[]> {
  return db.query<CollectionDoc, [number, number, number, number]>(`${COLLECTION_DOCS_SQL}\n       ORDER BY d.updated_at DESC, d.id DESC`).all(collectionId, userId, userId, userId);
}

/** One page of `listCollectionDocs` (the REST endpoint). */
export function listCollectionDocsPage(collectionId: number, userId: number, p: PageParams, filter: ListFilter = NO_FILTER) {
  const f = listFilterSql(filter);
  return pagedQuery<CollectionDoc>(
    `${COLLECTION_DOCS_SQL}${f.sql}\n       ORDER BY d.updated_at DESC, d.id DESC`,
    [collectionId, userId, userId, userId, ...f.args],
    p
  );
}

const COLLECTION_DOCS_SQL = `SELECT d.slug, d.title, d.language, d.privacy, d.group_id, d.view_count, d.created_at, d.updated_at,
              d.owner_id, u.handle AS owner_handle, u.display_name AS owner_display
       FROM documents d JOIN users u ON u.id = d.owner_id
       WHERE d.collection_id = ?
         AND (
           d.owner_id = ? OR d.privacy = 'public'
           OR (d.privacy = 'group' AND EXISTS (
                 SELECT 1 FROM group_members gm WHERE gm.group_id = d.group_id AND gm.user_id = ?))
           OR (d.privacy = 'private' AND EXISTS (
                 SELECT 1 FROM document_shares ds WHERE ds.doc_id = d.id AND ds.user_id = ?))
         )`;
