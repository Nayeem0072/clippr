import { db } from "../db/client.js";
import { diagramText, isDiagram } from "./diagram.js";
import { isSheet, parseSheet, workbookDiffText } from "./sheet.js";
import { diffText, type DiffResult } from "./diff.js";
import type { Document } from "../types/index.js";

/**
 * Paste version history. After every write that changes a paste's title or content, a snapshot
 * is stored in document_revisions under the paste's new updated_at (its version). To keep the
 * table small:
 * - saves by the same person within FOLD_WINDOW_S of their last revision replace it (a burst of
 *   ticks or autosaves is one revision), and
 * - only the newest MAX_REVISIONS per paste are kept.
 * Pastes created before history existed get a baseline (edited_by NULL) the first time they change.
 */

export const MAX_REVISIONS = 50;
export const FOLD_WINDOW_S = 300;

export type Revision = {
  id: number;
  document_id: number;
  version: number;
  title: string;
  content: string;
  language: string;
  edited_by: number | null;
  created_at: number;
};

export type RevisionSummary = Omit<Revision, "content"> & {
  editor_handle: string | null;
  editor_name: string | null;
  size: number;
};

/** Call before changing a paste: if it has no history yet, keep its current state as the baseline. */
export async function ensureBaseline(doc: Document): Promise<void> {
  await db
    .prepare(
      `INSERT INTO document_revisions (document_id, version, title, content, language, edited_by, created_at)
       SELECT ?, ?, ?, ?, ?, NULL, ?
       WHERE NOT EXISTS (SELECT 1 FROM document_revisions WHERE document_id = ?)`
    )
    .run(doc.id, doc.updated_at, doc.title, doc.content, doc.language, doc.updated_at, doc.id);
}

/**
 * Call after a write: snapshot the paste as it is now, folding into the editor's recent revision
 * unless `fold` is false (a restore is always its own version, so it can be undone).
 */
export async function recordRevision(documentId: number, editorId: number, opts: { fold?: boolean } = {}): Promise<void> {
  const doc = await db.query<Document, [number]>("SELECT * FROM documents WHERE id = ?").get(documentId);
  if (!doc) return;
  const latest = await db
    .query<Revision, [number]>("SELECT * FROM document_revisions WHERE document_id = ? ORDER BY version DESC LIMIT 1")
    .get(documentId);
  if (latest && latest.version === doc.updated_at) return; // already recorded
  if (latest && latest.title === doc.title && latest.content === doc.content) return; // nothing a reader would see changed

  // Don't fold into the creation revision's predecessor or a baseline: only into this editor's own
  // recent revision, and never when it's the only one (it's the paste's starting point).
  const count = (await db
    .query<{ n: number }, [number]>("SELECT COUNT(*) AS n FROM document_revisions WHERE document_id = ?")
    .get(documentId))!.n;
  const now = Math.floor(Date.now() / 1000);
  if (opts.fold !== false && latest && count > 1 && latest.edited_by === editorId && now - latest.created_at < FOLD_WINDOW_S) {
    await db
      .prepare("UPDATE document_revisions SET version = ?, title = ?, content = ?, language = ? WHERE id = ?")
      .run(doc.updated_at, doc.title, doc.content, doc.language, latest.id);
  } else {
    await db
      .prepare(
        `INSERT INTO document_revisions (document_id, version, title, content, language, edited_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (document_id, version) DO NOTHING`
      )
      .run(documentId, doc.updated_at, doc.title, doc.content, doc.language, editorId, now);
  }
  await db
    .prepare(
      `DELETE FROM document_revisions WHERE document_id = ? AND id NOT IN (
         SELECT id FROM document_revisions WHERE document_id = ? ORDER BY version DESC LIMIT ?)`
    )
    .run(documentId, documentId, MAX_REVISIONS);
}

/** Newest first. */
export function listRevisions(documentId: number, limit = MAX_REVISIONS): Promise<RevisionSummary[]> {
  return db
    .query<RevisionSummary, [number, number]>(
      `SELECT r.id, r.document_id, r.version, r.title, r.language, r.edited_by, r.created_at,
              u.handle AS editor_handle, u.display_name AS editor_name, length(r.content) AS size
       FROM document_revisions r LEFT JOIN users u ON u.id = r.edited_by
       WHERE r.document_id = ? ORDER BY r.version DESC LIMIT ?`
    )
    .all(documentId, limit);
}

export function getRevision(documentId: number, version: number): Promise<Revision | null> {
  return db
    .query<Revision, [number, number]>("SELECT * FROM document_revisions WHERE document_id = ? AND version = ?")
    .get(documentId, version);
}

/** The revision just before `version` (or null for the first). */
export function previousRevision(documentId: number, version: number): Promise<Revision | null> {
  return db
    .query<Revision, [number, number]>(
      "SELECT * FROM document_revisions WHERE document_id = ? AND version < ? ORDER BY version DESC LIMIT 1"
    )
    .get(documentId, version);
}

/** The version that was current at time `ts`: the newest revision at or before it, else the oldest one. */
export async function revisionAt(documentId: number, ts: number): Promise<Revision | null> {
  return (
    (await db
      .query<Revision, [number, number]>(
        "SELECT * FROM document_revisions WHERE document_id = ? AND version <= ? ORDER BY version DESC LIMIT 1"
      )
      .get(documentId, ts)) ??
    (await db
      .query<Revision, [number]>("SELECT * FROM document_revisions WHERE document_id = ? ORDER BY version ASC LIMIT 1")
      .get(documentId))
  );
}

/**
 * What's compared: diagrams by their label text (the JSON scene isn't readable as a diff), sheets
 * row by row with tab-separated raw cells.
 */
export function diffableText(content: string, language: string): string {
  if (isSheet(language)) {
    const sheet = parseSheet(content);
    return sheet ? workbookDiffText(sheet) : "";
  }
  if (!isDiagram(language)) return content;
  try {
    return diagramText((JSON.parse(content) as { elements?: unknown }).elements);
  } catch {
    return "";
  }
}

export type VersionLike = { title: string; content: string; language: string };

export function diffVersions(from: VersionLike | null, to: VersionLike): DiffResult & { title_changed: { from: string; to: string } | null } {
  const before = from ? diffableText(from.content, from.language) : "";
  const after = diffableText(to.content, to.language);
  const d = diffText(before, after);
  return { ...d, title_changed: from && from.title !== to.title ? { from: from.title, to: to.title } : null };
}
