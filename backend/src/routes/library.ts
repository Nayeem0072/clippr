import { Hono } from "hono";
import { requireAuth } from "../middleware/auth.js";
import { LIBRARY_VIEWS, getLibrary, libraryUnreadCount, markAllLibraryRead, type LibraryView } from "../lib/library.js";
import { parseListFilter } from "../lib/listFilters.js";
import type { Variables } from "../types/index.js";

const app = new Hono<{ Variables: Variables }>();

// GET /api/library?view=all|unread|shared|saved&q=&kind=&privacy=&group=&page=&limit= — pastes sent or shared with
// the user and pastes they saved, one row per paste (lib/library.ts).
app.get("/", requireAuth, async (c) => {
  const me = c.var.user!;
  const v = c.req.query("view") ?? "all";
  if (!LIBRARY_VIEWS.includes(v as LibraryView)) return c.json({ error: "view must be all, unread, shared or saved" }, 400);
  const filter = parseListFilter((k) => c.req.query(k));
  if ("error" in filter) return c.json({ error: filter.error }, 400);
  const page = Number(c.req.query("page") ?? 1);
  const limit = Number(c.req.query("limit") ?? 30);
  return c.json(
    await getLibrary(me.id, {
      view: v as LibraryView,
      q: c.req.query("q"),
      filter,
      page: Number.isFinite(page) ? page : 1,
      limit: Number.isFinite(limit) ? limit : 30,
    })
  );
});

// GET /api/library/unread — how many pastes have an unread send or share (the nav badge).
app.get("/unread", requireAuth, async (c) => c.json({ count: await libraryUnreadCount(c.var.user!.id) }));

// POST /api/library/read-all — mark every send and share to the user read.
app.post("/read-all", requireAuth, async (c) => c.json({ ok: true, updated: await markAllLibraryRead(c.var.user!.id) }));

export default app;
