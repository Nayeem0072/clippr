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
