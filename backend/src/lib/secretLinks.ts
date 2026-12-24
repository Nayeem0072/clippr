import { customAlphabet } from "nanoid";
import { db } from "../db/client.js";
import { pagedQuery, type PageParams } from "./pagination.js";
import type { Document } from "../types/index.js";

/**
 * Secret links: a private paste's owner can open it to anyone holding the link for some days. After
 * that the link shows only the title, and visitors can ask the owner to open it again. A link never
 * gives an account access: canViewDoc and viewableSql don't know about it.
 */
export const MAX_LINK_DAYS = 365;
/** Unanswered requests kept per link. */
export const MAX_LINK_REQUESTS = 50;
export const MAX_REQUEST_NAME = 60;
export const MAX_REQUEST_MESSAGE = 500;

const newKey = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ", 32);

export type SecretLink = { key: string; expires_at: number };

export const isLinkDays = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_LINK_DAYS;

export const LINK_DAYS_ERROR = `days must be a whole number from 1 to ${MAX_LINK_DAYS}`;

export const getLink = (docId: number) =>
  db.query<SecretLink, [number]>("SELECT key, expires_at FROM document_links WHERE doc_id = ?").get(docId);

/** Opens the paste's link for `days` from now, creating it if needed, and clears the waiting requests. */
export async function openLink(docId: number, days: number): Promise<SecretLink> {
  await db.transaction(async () => {
    await db
      .prepare(
        `INSERT INTO document_links (doc_id, key, expires_at) VALUES (?, ?, unixepoch() + ?)
         ON CONFLICT(doc_id) DO UPDATE SET expires_at = excluded.expires_at`
      )
      .run(docId, newKey(), days * 86_400);
    await db.prepare("DELETE FROM link_requests WHERE doc_id = ?").run(docId);
  });
  return (await getLink(docId))!;
}

/** Turns the link off for good: its key stops working and its requests go. */
export const removeLink = (docId: number) => db.prepare("DELETE FROM document_links WHERE doc_id = ?").run(docId);

/** The private paste a key belongs to, and whether the link is open now. */
export async function findByKey(key: string): Promise<{ doc: Document; expires_at: number; open: boolean } | null> {
  const link = await db
    .query<{ doc_id: number; expires_at: number; open: number }, [string]>(
      "SELECT doc_id, expires_at, expires_at > unixepoch() AS open FROM document_links WHERE key = ?"
    )
    .get(key);
  if (!link) return null;
  const doc = await db
    .query<Document, [number]>("SELECT * FROM documents WHERE id = ? AND privacy = 'private'")
    .get(link.doc_id);
  return doc ? { doc, expires_at: link.expires_at, open: !!link.open } : null;
}

export type LinkRequest = {
  id: number;
  handle: string | null;
  name: string | null;
  message: string | null;
  created_at: number;
};

export const listRequests = (docId: number, p: PageParams) =>
  pagedQuery<LinkRequest>(
    `SELECT r.id, u.handle, r.name, r.message, r.created_at
     FROM link_requests r LEFT JOIN users u ON u.id = r.requester_id
     WHERE r.doc_id = ? ORDER BY r.created_at DESC, r.id DESC`,
    [docId],
    p
  );

/** Saves a request. A signed-in user has one per link; asking again replaces it. False when the link has too many. */
export async function addRequest(
  doc: Pick<Document, "id" | "owner_id">,
  from: { userId: number } | { name: string },
  message: string | null
): Promise<boolean> {
  const { n } = (await db.query<{ n: number }, [number]>("SELECT COUNT(*) AS n FROM link_requests WHERE doc_id = ?").get(doc.id))!;
  if (n >= MAX_LINK_REQUESTS) return false;
  await db
    .prepare(
      `INSERT INTO link_requests (doc_id, owner_id, requester_id, name, message) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(doc_id, requester_id) WHERE requester_id IS NOT NULL
       DO UPDATE SET message = excluded.message, created_at = unixepoch(), read_at = NULL`
    )
    .run(doc.id, doc.owner_id, "userId" in from ? from.userId : null, "name" in from ? from.name : null, message);
  return true;
}
