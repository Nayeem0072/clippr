import { Hono } from "hono";
import { db } from "../db/client.js";
import { requireAuth } from "../middleware/auth.js";
import { deleteComment, editComment, resolveThread } from "../lib/comments.js";
import type { Variables } from "../types/index.js";

/** /api/comments — actions on one comment, and comment notifications. Listing and posting are under /api/documents/:slug/comments. */
const app = new Hono<{ Variables: Variables }>();

// PATCH /api/comments/notifications/read-all — mark every comment notification read
app.patch("/notifications/read-all", requireAuth, async (c) => {
  await db.prepare("UPDATE comment_notifications SET read_at = unixepoch() WHERE user_id = ? AND read_at IS NULL").run(c.var.user.id);
  return c.json({ ok: true });
});

// PATCH /api/comments/notifications/:id/read
app.patch("/notifications/:id/read", requireAuth, async (c) => {
  await db
    .prepare("UPDATE comment_notifications SET read_at = unixepoch() WHERE id = ? AND user_id = ? AND read_at IS NULL")
    .run(Number(c.req.param("id")), c.var.user.id);
  return c.json({ ok: true });
});

// PATCH /api/comments/:id { body } — author only
app.patch("/:id", requireAuth, async (c) => {
  const body = await c.req.json().catch(() => null);
  const r = await editComment(c.var.user, Number(c.req.param("id")), body?.body);
  if (!r.ok) return c.json({ error: r.error }, r.status);
  return c.json({ comment: r.comment });
});

// POST /api/comments/:id/resolve { resolved?: boolean } — resolve (default) or reopen the thread
app.post("/:id/resolve", requireAuth, async (c) => {
  const body = await c.req.json().catch(() => null);
  const r = await resolveThread(c.var.user, Number(c.req.param("id")), body?.resolved !== false);
  if (!r.ok) return c.json({ error: r.error }, r.status);
  return c.json({ comment: r.comment });
});

// DELETE /api/comments/:id — author or the paste's editors (deletes its replies too)
app.delete("/:id", requireAuth, async (c) => {
  const r = await deleteComment(c.var.user, Number(c.req.param("id")));
  if (!r.ok) return c.json({ error: r.error }, r.status);
  return c.json({ ok: true });
});

export default app;
