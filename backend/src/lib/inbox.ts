import { db } from "../db/client.js";
import type { AuthUser, Collection } from "../types/index.js";

/**
 * The inbox: a personal collection named "inbox" for handing things between devices and
 * sessions ("save this for my laptop"). Claude adds to it with send_to_inbox and picks items up
 * with read_inbox; inbox_done takes an item out (the paste itself stays). It's an ordinary
 * collection, so the user can also file pastes into it from the web app.
 */
export const INBOX_COLLECTION_NAME = "inbox";

export async function ensureInbox(user: AuthUser): Promise<Collection> {
  const find = () =>
    db
      .query<Collection, [number, string]>(
        "SELECT * FROM collections WHERE owner_id = ? AND group_id IS NULL AND name = ? COLLATE NOCASE ORDER BY id LIMIT 1"
      )
      .get(user.id, INBOX_COLLECTION_NAME);
  const existing = await find();
  if (existing) return existing;
  await db.prepare("INSERT INTO collections (name, owner_id, group_id) VALUES (?, ?, NULL)").run(INBOX_COLLECTION_NAME, user.id);
  return (await find())!;
}

export type InboxItem = { id: number; slug: string; title: string; language: string; content: string; created_at: number; updated_at: number };

/** Items in the inbox, oldest first (the order they were handed over). */
export function listInbox(inbox: Collection, user: AuthUser): Promise<InboxItem[]> {
  return db
    .query<InboxItem, [number, number]>(
      `SELECT id, slug, title, language, content, created_at, updated_at FROM documents
       WHERE collection_id = ? AND owner_id = ? ORDER BY created_at, id`
    )
    .all(inbox.id, user.id);
}

/** Take pastes out of the inbox. Filing isn't an edit, so updated_at stays (like PUT /:slug/collection). */
export async function markInboxDone(inbox: Collection, user: AuthUser, slugs: string[]): Promise<{ done: string[]; missing: string[] }> {
  const done: string[] = [];
  const missing: string[] = [];
  for (const slug of slugs) {
    const r = await db
      .prepare("UPDATE documents SET collection_id = NULL WHERE slug = ? AND collection_id = ? AND owner_id = ?")
      .run(slug, inbox.id, user.id);
    (r.changes > 0 ? done : missing).push(slug);
  }
  return { done, missing };
}
