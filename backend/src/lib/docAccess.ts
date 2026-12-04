import { db } from "../db/client.js";
import type { Document } from "../types/index.js";

export async function canViewDoc(doc: Document, userId: number | null): Promise<boolean> {
  if (doc.privacy === "public") return true;
  if (!userId) return false;
  if (doc.owner_id === userId) return true;
  if (doc.privacy === "private") {
    const shared = await db
      .query<{ doc_id: number }, [number, number]>(
        "SELECT doc_id FROM document_shares WHERE doc_id = ? AND user_id = ?"
      )
      .get(doc.id, userId);
    return !!shared;
  }
  if (doc.privacy === "group" && doc.group_id) {
    const member = await db
      .query<{ user_id: number }, [number, number]>(
        "SELECT user_id FROM group_members WHERE group_id = ? AND user_id = ?"
      )
      .get(doc.group_id, userId);
    return !!member;
  }
  return false;
}

/**
 * Who may edit a paste's title and content: the owner, and members of the paste's group when
 * it's a group paste. Changing privacy/group, filing and deleting stay owner-only.
 */
export async function canEditDoc(doc: Document, userId: number | null): Promise<boolean> {
  if (!userId) return false;
  if (doc.owner_id === userId) return true;
  if (doc.privacy === "group" && doc.group_id) {
    const member = await db
      .query<{ user_id: number }, [number, number]>(
        "SELECT user_id FROM group_members WHERE group_id = ? AND user_id = ?"
      )
      .get(doc.group_id, userId);
    return !!member;
  }
  return false;
}

/** Who may tick checklist items: the same people who may edit the paste. */
export function canCheckDoc(doc: Document, userId: number | null): Promise<boolean> {
  return canEditDoc(doc, userId);
}

/**
 * SQL condition for "the user may view paste `alias`", mirroring canViewDoc for list queries
 * (no N+1). Takes the user's id three times as parameters. Group pastes drop out when the user
 * leaves the group, private ones when the share is removed.
 */
export function viewableSql(alias = "d"): string {
  return `(
    ${alias}.owner_id = ?
    OR ${alias}.privacy = 'public'
    OR (
      ${alias}.privacy = 'group'
      AND ${alias}.group_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id = ${alias}.group_id AND gm.user_id = ?)
    )
    OR (
      ${alias}.privacy = 'private'
      AND EXISTS (SELECT 1 FROM document_shares ds2 WHERE ds2.doc_id = ${alias}.id AND ds2.user_id = ?)
    )
  )`;
}
