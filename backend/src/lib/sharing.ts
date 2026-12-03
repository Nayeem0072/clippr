import { db } from "../db/client.js";
import { canViewDoc } from "./docAccess.js";
import type { AuthUser, Document } from "../types/index.js";

/**
 * Giving a paste to another person, shared by the REST routes (POST /api/sends,
 * POST /api/documents/:slug/shares) and the MCP share_paste tool:
 *
 * - **send** (public / group pastes): puts it in their notifications and "Sent to me" inbox, with an
 *   optional message. Anyone who can see the paste may send it; a group paste only to group members.
 * - **share** (private pastes): lets them see it. Owner only.
 */

export type Recipient = { id: number; handle: string; display_name: string | null };
export type ShareError = { ok: false; status: 400 | 403 | 404; error: string };

/** A user by handle (a leading "@" is fine) or email. */
export function findUser(handleOrEmail: string): Promise<Recipient | null> {
  const v = handleOrEmail.trim();
  const handle = v.startsWith("@") ? v.slice(1) : v;
  return db
    .query<Recipient, [string, string]>("SELECT id, handle, display_name FROM users WHERE handle = ? OR email = ? LIMIT 1")
    .get(handle, v);
}

export async function sendDoc(
  me: AuthUser,
  doc: Document,
  handleOrEmail: string,
  message: string | null
): Promise<{ ok: true; id: number; recipient: Recipient; already: boolean } | ShareError> {
  if (!(await canViewDoc(doc, me.id))) return { ok: false, status: 403, error: "Forbidden" };
  if (doc.privacy === "private") return { ok: false, status: 400, error: "Cannot send a private document" };

  const recipient = await findUser(handleOrEmail);
  if (!recipient) return { ok: false, status: 404, error: "User not found" };
  if (recipient.id === me.id) return { ok: false, status: 400, error: "Cannot send to yourself" };

  if (doc.privacy === "group" && doc.group_id) {
    const member = await db
      .query<{ user_id: number }, [number, number]>("SELECT user_id FROM group_members WHERE group_id = ? AND user_id = ?")
      .get(doc.group_id, recipient.id);
    if (!member) return { ok: false, status: 403, error: "Recipient is not a member of this document's group" };
  }

  const result = await db
    .prepare("INSERT OR IGNORE INTO document_sends (doc_id, sender_id, recipient_id, message) VALUES (?, ?, ?, ?)")
    .run(doc.id, me.id, recipient.id, message ?? null);
  return { ok: true, id: Number(result.lastInsertRowid), recipient, already: result.changes === 0 };
}

export async function shareDoc(
  me: AuthUser,
  doc: Pick<Document, "id" | "owner_id">,
  handleOrEmail: string
): Promise<{ ok: true; recipient: Recipient; already: boolean } | ShareError> {
  if (doc.owner_id !== me.id) return { ok: false, status: 403, error: "Forbidden" };
  const recipient = await findUser(handleOrEmail);
  if (!recipient) return { ok: false, status: 404, error: "User not found" };
  if (recipient.id === me.id) return { ok: false, status: 400, error: "Cannot share with yourself" };
  const r = await db
    .prepare("INSERT OR IGNORE INTO document_shares (doc_id, user_id, shared_by) VALUES (?, ?, ?)")
    .run(doc.id, recipient.id, me.id);
  return { ok: true, recipient, already: r.changes === 0 };
}
