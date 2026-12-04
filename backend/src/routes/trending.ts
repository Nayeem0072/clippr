import { Hono } from "hono";
import { pageParams, pagedQuery } from "../lib/pagination.js";
import { optionalAuth } from "../middleware/optionalAuth.js";
import type { AuthUser } from "../types/index.js";

const app = new Hono<{ Variables: { user: AuthUser | null } }>();

// GET /api/trending?limit=20&days=7
app.get("/", optionalAuth, async (c) => {
  const p = pageParams((k) => c.req.query(k), { defaultLimit: 20, maxLimit: 50 });
  const rawDays = Number(c.req.query("days") ?? 7);
  const days = Number.isFinite(rawDays) ? Math.max(1, Math.min(Math.floor(rawDays), 30)) : 7;
  const since = Math.floor(Date.now() / 1000) - days * 86400;

  // Public pastes ranked by views in the window, then (padding) by all-time views.
  const { items: results, meta } = await pagedQuery<{
    slug: string; title: string; language: string; privacy: string;
    created_at: number; view_count: number;
    owner_handle: string; owner_display_name: string | null;
    weekly_views: number;
  }>(
    `SELECT d.slug, d.title, d.language, d.privacy, d.created_at, d.view_count,
            u.handle AS owner_handle, u.display_name AS owner_display_name,
            COALESCE(w.n, 0) AS weekly_views
     FROM documents d
     JOIN users u ON d.owner_id = u.id
     LEFT JOIN (SELECT doc_id, COUNT(*) AS n FROM document_views WHERE viewed_at >= ? GROUP BY doc_id) w ON w.doc_id = d.id
     WHERE d.privacy = 'public'
     ORDER BY weekly_views DESC, d.view_count DESC, d.created_at DESC, d.id DESC`,
    [since],
    p
  );

  return c.json({ results, window_days: days, ...meta });
});

export default app;
