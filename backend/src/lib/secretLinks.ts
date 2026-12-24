import { customAlphabet } from "nanoid";
import { db } from "../db/client.js";
import { pagedQuery, type PageParams } from "./pagination.js";

/**
 * Secret links: a private paste's owner can open it to anyone holding the link for some days. After
 * that the link shows only the title, and visitors can ask the owner to open it again. A link never
 * gives an account access: canViewDoc and viewableSql don't know about it.
 */
export const MAX_LINK_DAYS = 365;
/** Unanswered requests kept per link. */
export const MAX_LINK_REQUESTS = 50;
/** Unanswered requests older than this are deleted when the link is next asked for or its requests are listed. */
export const REQUEST_KEEP_DAYS = 90;
/** Requests one person can send for one link in an hour. */
export const MAX_REQUESTS_PER_HOUR = 5;
export const MAX_REQUEST_NAME = 60;
export const MAX_REQUEST_MESSAGE = 500;

const newKey = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ", 32);

export type SecretLink = { key: string; expires_at: number };

export const isLinkDays = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_LINK_DAYS;

export const LINK_DAYS_ERROR = `days must be a whole number from 1 to ${MAX_LINK_DAYS}`;

export const getLink = (docId: number) =>
  db.query<SecretLink, [number]>("SELECT key, expires_at FROM document_links WHERE doc_id = ?").get(docId);

/**
 * Opens the paste's link for `days` from now, creating it if needed, and clears the waiting
 * requests. Null, with nothing changed, if the paste isn't private.
 */
export function openLink(docId: number, days: number): Promise<SecretLink | null> {
  return db.transaction(async () => {
    const { changes } = await db
      .prepare(
        `INSERT INTO document_links (doc_id, key, expires_at)
         SELECT id, ?, unixepoch() + ? FROM documents WHERE id = ? AND privacy = 'private'
         ON CONFLICT(doc_id) DO UPDATE SET expires_at = excluded.expires_at`
      )
      .run(newKey(), days * 86_400, docId);
    if (changes === 0) return null;
    await db.prepare("DELETE FROM link_requests WHERE doc_id = ?").run(docId);
    return getLink(docId);
  });
}

/** Turns the link off for good: its key stops working and its requests go. */
export const removeLink = (docId: number) => db.prepare("DELETE FROM document_links WHERE doc_id = ?").run(docId);

/** What a key leads to. The paste's content fields are null once the link has expired. */
export type LinkedPaste = {
  doc_id: number;
  owner_id: number;
  owner_handle: string;
  title: string;
  expires_at: number;
  open: number;
  content: string | null;
  language: string | null;
  highlighted_html: string | null;
};

/** The private paste a key belongs to, and whether the link is open now. */
export const findByKey = (key: string) =>
  db
    .query<LinkedPaste, [string]>(
      `SELECT d.id AS doc_id, d.owner_id, u.handle AS owner_handle, d.title, l.expires_at, l.expires_at > unixepoch() AS open,
         CASE WHEN l.expires_at > unixepoch() THEN d.content END AS content,
         CASE WHEN l.expires_at > unixepoch() THEN d.language END AS language,
         CASE WHEN l.expires_at > unixepoch() THEN d.highlighted_html END AS highlighted_html
       FROM document_links l
       JOIN documents d ON d.id = l.doc_id AND d.privacy = 'private'
       JOIN users u ON u.id = d.owner_id
       WHERE l.key = ?`
    )
    .get(key);

export type LinkRequest = {
  id: number;
  handle: string | null;
  name: string | null;
  message: string | null;
  created_at: number;
};

const dropOldRequests = (docId: number) =>
  db.prepare("DELETE FROM link_requests WHERE doc_id = ? AND created_at < unixepoch() - ?").run(docId, REQUEST_KEEP_DAYS * 86_400);

export async function listRequests(docId: number, p: PageParams) {
  await dropOldRequests(docId);
  return pagedQuery<LinkRequest>(
    `SELECT r.id, u.handle, r.name, r.message, r.created_at
     FROM link_requests r LEFT JOIN users u ON u.id = r.requester_id
     WHERE r.doc_id = ? ORDER BY r.created_at DESC, r.id DESC`,
    [docId],
    p
  );
}

/** Saves a request. A signed-in user has one per link; asking again replaces it. False when the link has too many. */
export async function addRequest(
  link: Pick<LinkedPaste, "doc_id" | "owner_id">,
  from: { userId: number } | { name: string },
  message: string | null
): Promise<boolean> {
  await dropOldRequests(link.doc_id);
  const userId = "userId" in from ? from.userId : null;
  const { changes } = await db
    .prepare(
      `INSERT INTO link_requests (doc_id, owner_id, requester_id, name, message)
       SELECT ?, ?, ?, ?, ?
       WHERE (SELECT COUNT(*) FROM link_requests WHERE doc_id = ?) < ?
          OR EXISTS (SELECT 1 FROM link_requests WHERE doc_id = ? AND requester_id = ?)
       ON CONFLICT(doc_id, requester_id) WHERE requester_id IS NOT NULL
       DO UPDATE SET message = excluded.message, created_at = unixepoch(), read_at = NULL`
    )
    .run(link.doc_id, link.owner_id, userId, "name" in from ? from.name : null, message, link.doc_id, MAX_LINK_REQUESTS, link.doc_id, userId);
  return changes > 0;
}
