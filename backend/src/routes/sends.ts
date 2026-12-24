import { Hono } from "hono";
import { db } from "../db/client.js";
import { requireAuth } from "../middleware/auth.js";
import { sendDoc } from "../lib/sharing.js";
import { viewableSql } from "../lib/docAccess.js";
import { pageParams, slicePage } from "../lib/pagination.js";
import type { Variables, AuthUser, Document } from "../types/index.js";

const app = new Hono<{ Variables: Variables }>();

// POST /api/sends — send a doc to a user
app.post("/", requireAuth, async (c) => {
  const me = c.var.user;
  const body = await c.req.json();
  const { doc_slug, handle_or_email, message } = body ?? {};

  if (!doc_slug) return c.json({ error: "doc_slug is required" }, 400);
  if (!handle_or_email) return c.json({ error: "handle_or_email is required" }, 400);

  const doc = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(doc_slug);
  if (!doc) return c.json({ error: "Document not found" }, 404);

  const r = await sendDoc(me, doc, String(handle_or_email), message ?? null);
  if (!r.ok) return c.json({ error: r.error }, r.status);
  const { id, recipient } = r;
  return c.json({ id, sent_to: { handle: recipient.handle, display_name: recipient.display_name } }, 201);
});

// GET /api/sends/inbox — paginated list of docs sent to me
app.get("/inbox", requireAuth, async (c) => {
  const me = c.var.user;
  const { page, limit, offset } = pageParams((k) => c.req.query(k), { defaultLimit: 20, maxLimit: 100 });
  const q = c.req.query("q") ?? null;

  const filter = q ? `%${q}%` : null;

  const sends = await db
    .query<
      {
        send_id: number;
        message: string | null;
        read_at: number | null;
        sent_at: number;
        slug: string;
        title: string;
        language: string;
        privacy: string;
        sender_handle: string;
        sender_display_name: string | null;
      },
      [number, string | null, string | null, string | null, number, number]
    >(
      `SELECT
         ds.id        AS send_id,
         ds.message,
         ds.read_at,
         ds.created_at AS sent_at,
         d.slug,
         d.title,
         d.language,
         d.privacy,
         u.handle     AS sender_handle,
         u.display_name AS sender_display_name
       FROM document_sends ds
       JOIN documents d ON ds.doc_id    = d.id
       JOIN users u     ON ds.sender_id = u.id
       WHERE ds.recipient_id = ?
         AND (? IS NULL OR d.title LIKE ? OR u.handle LIKE ?)
       ORDER BY ds.created_at DESC
       LIMIT ? OFFSET ?`
    )
    .all(me.id, filter, filter, filter, limit, offset);

  const total = (
    await db
      .query<{ cnt: number }, [number, string | null, string | null, string | null]>(
        `SELECT COUNT(*) AS cnt
         FROM document_sends ds
         JOIN documents d ON ds.doc_id    = d.id
         JOIN users u     ON ds.sender_id = u.id
         WHERE ds.recipient_id = ?
           AND (? IS NULL OR d.title LIKE ? OR u.handle LIKE ?)`
      )
      .get(me.id, filter, filter, filter)
  )!.cnt;

  return c.json({ sends, page, limit, total, has_more: offset + sends.length < total });
});

// GET /api/sends/notifications — recent notifications for bell dropdown (doc sends + group invites)
// GET /api/sends/notifications?page=&limit= — the bell: sends, group invites and comment
// notifications, unread first, then newest first.
app.get("/notifications", requireAuth, async (c) => {
  const me = c.var.user;
  const p = pageParams((k) => c.req.query(k), { defaultLimit: 25, maxLimit: 100 });

  type NotificationRow = {
    id: number;
    type: "document_send" | "group_invite" | "comment" | "link_request";
    read_at: number | null;
    created_at: number;
    message: string | null;
    doc_slug: string | null;
    doc_title: string | null;
    doc_language: string | null;
    sender_handle: string | null;
    group_slug: string | null;
    group_name: string | null;
    inviter_handle: string | null;
    reason?: "comment" | "reply" | "mention";
    comment_id?: number;
    via?: "web" | "claude";
    /** link_request from a visitor without an account. */
    requester_name?: string | null;
  };

  // Split into two queries to work around bun:sqlite's ? binding limitation across UNION ALL
  const docSends = await db
    .query<NotificationRow, [number]>(
      `SELECT
         ds.id              AS id,
         'document_send'    AS type,
         ds.read_at,
         ds.created_at,
         ds.message,
         d.slug             AS doc_slug,
         d.title            AS doc_title,
         d.language         AS doc_language,
         u.handle           AS sender_handle,
         NULL               AS group_slug,
         NULL               AS group_name,
         NULL               AS inviter_handle
       FROM document_sends ds
       JOIN documents d ON ds.doc_id    = d.id
       JOIN users u     ON ds.sender_id = u.id
       WHERE ds.recipient_id = ?`
    )
    .all(me.id);

  const groupInvites = await db
    .query<NotificationRow, [number]>(
      `SELECT
         gi.id              AS id,
         'group_invite'     AS type,
         gi.read_at,
         gi.created_at,
         gi.message,
         NULL               AS doc_slug,
         NULL               AS doc_title,
         NULL               AS doc_language,
         NULL               AS sender_handle,
         g.slug             AS group_slug,
         g.name             AS group_name,
         u.handle           AS inviter_handle
       FROM group_handle_invites gi
       JOIN groups g ON gi.group_id  = g.id
       JOIN users u  ON gi.inviter_id = u.id
       WHERE gi.invitee_id = ? AND gi.status = 'pending'`
    )
    .all(me.id);

  // Comments on your pastes, replies to you, and @mentions — only while you can still see the paste.
  const commentRows = await db
    .query<NotificationRow, [number, number, number, number]>(
      `SELECT
         n.id               AS id,
         'comment'          AS type,
         n.read_at,
         n.created_at,
         substr(cm.body, 1, 140) AS message,
         d.slug             AS doc_slug,
         d.title            AS doc_title,
         d.language         AS doc_language,
         u.handle           AS sender_handle,
         NULL               AS group_slug,
         NULL               AS group_name,
         NULL               AS inviter_handle,
         n.reason           AS reason,
         cm.id              AS comment_id,
         cm.via             AS via
       FROM comment_notifications n
       JOIN document_comments cm ON cm.id = n.comment_id
       JOIN documents d ON d.id = cm.doc_id
       JOIN users u ON u.id = cm.author_id
       WHERE n.user_id = ? AND ${viewableSql("d")}`
    )
    .all(me.id, me.id, me.id, me.id);

  // People asking you to open an expired secret link again.
  const linkRequests = await db
    .query<NotificationRow, [number]>(
      `SELECT
         r.id               AS id,
         'link_request'     AS type,
         r.read_at,
         r.created_at,
         substr(r.message, 1, 140) AS message,
         d.slug             AS doc_slug,
         d.title            AS doc_title,
         d.language         AS doc_language,
         u.handle           AS sender_handle,
         NULL               AS group_slug,
         NULL               AS group_name,
         NULL               AS inviter_handle,
         r.name             AS requester_name
       FROM link_requests r
       JOIN documents d ON d.id = r.doc_id
       LEFT JOIN users u ON u.id = r.requester_id
       WHERE r.owner_id = ?`
    )
    .all(me.id);

  const all = [...docSends, ...groupInvites, ...commentRows, ...linkRequests].sort((a, b) => {
    if (a.read_at === null && b.read_at !== null) return -1;
    if (a.read_at !== null && b.read_at === null) return 1;
    return b.created_at - a.created_at || b.id - a.id;
  });
  const { items: notifications, meta } = slicePage(all, p);

  return c.json({ notifications, ...meta });
});

// GET /api/sends/unread-count
app.get("/unread-count", requireAuth, async (c) => {
  const me = c.var.user;
  const { cnt } = (await db
    .query<{ cnt: number }, [number, number, number, number]>(
      `SELECT (
         SELECT COUNT(*) FROM document_sends WHERE recipient_id = ? AND read_at IS NULL
       ) + (
         SELECT COUNT(*) FROM group_handle_invites WHERE invitee_id = ? AND status = 'pending' AND read_at IS NULL
       ) + (
         SELECT COUNT(*) FROM comment_notifications WHERE user_id = ? AND read_at IS NULL
       ) + (
         SELECT COUNT(*) FROM link_requests WHERE owner_id = ? AND read_at IS NULL
       ) AS cnt`
    )
    .get(me.id, me.id, me.id, me.id))!;
  return c.json({ count: cnt });
});

// PATCH /api/sends/read-all — mark all as read (doc sends + group invites)
app.patch("/read-all", requireAuth, async (c) => {
  const me = c.var.user;
  const result = await db
    .prepare("UPDATE document_sends SET read_at = unixepoch() WHERE recipient_id = ? AND read_at IS NULL")
    .run(me.id);
  await db.prepare(
    "UPDATE group_handle_invites SET read_at = unixepoch() WHERE invitee_id = ? AND status = 'pending' AND read_at IS NULL"
  ).run(me.id);
  await db.prepare("UPDATE comment_notifications SET read_at = unixepoch() WHERE user_id = ? AND read_at IS NULL").run(me.id);
  await db.prepare("UPDATE link_requests SET read_at = unixepoch() WHERE owner_id = ? AND read_at IS NULL").run(me.id);
  return c.json({ ok: true, updated: result.changes });
});

// PATCH /api/sends/:sendId/read — mark one as read
app.patch("/:sendId/read", requireAuth, async (c) => {
  const me = c.var.user;
  const sendId = Number(c.req.param("sendId"));
  await db.prepare(
    "UPDATE document_sends SET read_at = unixepoch() WHERE id = ? AND recipient_id = ? AND read_at IS NULL"
  ).run(sendId, me.id);
  return c.json({ ok: true });
});

export default app;
