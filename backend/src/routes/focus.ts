import { Hono } from "hono";
import { db } from "../db/client.js";
import { requireAuth } from "../middleware/auth.js";
import { canViewDoc } from "../lib/docAccess.js";
import { getFocusPage, getPin, pinDoc, unpinDoc, validPinExpiry } from "../lib/focus.js";
import { parseListFilter } from "../lib/listFilters.js";
import { pageMeta, pageParams } from "../lib/pagination.js";
import type { Variables, Document } from "../types/index.js";

const app = new Hono<{ Variables: Variables }>();

// GET /api/focus?kind=&privacy=&group=&page=&limit= — the pastes the user is busy with: pinned first, then by decayed activity.
app.get("/", requireAuth, async (c) => {
  const p = pageParams((k) => c.req.query(k), { defaultLimit: 8, maxLimit: 50 });
  const filter = parseListFilter((k) => c.req.query(k));
  if ("error" in filter) return c.json({ error: filter.error }, 400);
  const { items, total } = await getFocusPage(c.var.user.id, p.limit, p.offset, filter);
  return c.json({ items, ...pageMeta(p, items.length, total) });
});

// GET /api/focus/pins/:slug — is this paste pinned by the user, and until when?
app.get("/pins/:slug", requireAuth, async (c) => {
  const doc = await db.query<{ id: number }, [string]>("SELECT id FROM documents WHERE slug = ?").get(c.req.param("slug"));
  if (!doc) return c.json({ error: "Not found" }, 404);
  const pin = await getPin(c.var.user.id, doc.id);
  return c.json({ pinned: !!pin, expires_at: pin?.expires_at ?? null });
});

// PUT /api/focus/pins/:slug { expires_at: unix seconds | null } — pin (or re-pin) a paste.
// The client works out "end of today" itself: the server doesn't know the user's timezone.
app.put("/pins/:slug", requireAuth, async (c) => {
  const me = c.var.user;
  const doc = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(c.req.param("slug"));
  if (!doc) return c.json({ error: "Not found" }, 404);
  if (!(await canViewDoc(doc, me.id))) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json().catch(() => null);
  const v = validPinExpiry(body?.expires_at === undefined ? null : body.expires_at);
  if (!v.ok) return c.json({ error: v.error }, 400);

  const pin = await pinDoc(me.id, doc.id, v.expires_at);
  return c.json({ pinned: true, expires_at: pin.expires_at });
});

// DELETE /api/focus/pins/:slug — unpin (idempotent).
app.delete("/pins/:slug", requireAuth, async (c) => {
  const doc = await db.query<{ id: number }, [string]>("SELECT id FROM documents WHERE slug = ?").get(c.req.param("slug"));
  if (!doc) return c.json({ error: "Not found" }, 404);
  await unpinDoc(c.var.user.id, doc.id);
  return c.json({ ok: true });
});

export default app;
