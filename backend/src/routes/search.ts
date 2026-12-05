import { Hono } from "hono";
import { optionalAuth } from "../middleware/optionalAuth.js";
import { canViewCollection, getCollection } from "../lib/collections.js";
import { parseListFilter } from "../lib/listFilters.js";
import { searchDocs } from "../lib/searchDocs.js";
import type { AuthUser } from "../types/index.js";

const app = new Hono<{ Variables: { user: AuthUser | null } }>();

// GET /api/search?q=&org=&lang=&kind=&privacy=&group=&collection_id=&mine=1&page=&limit= (org= accepts a group slug)
app.get("/", optionalAuth, async (c) => {
  const q = c.req.query("q")?.trim();
  if (!q || q.length < 2) return c.json({ error: "q must be at least 2 characters" }, 400);
  const me = c.var.user;
  const filter = parseListFilter((k) => c.req.query(k));
  if ("error" in filter) return c.json({ error: filter.error }, 400);

  let collectionId: number | undefined;
  const colParam = c.req.query("collection_id");
  if (colParam !== undefined) {
    const col = await getCollection(colParam);
    if (!col || !(await canViewCollection(col, me?.id ?? null))) return c.json({ error: "Collection not found" }, 404);
    collectionId = col.id;
  }

  return c.json(
    await searchDocs({
      q,
      userId: me?.id ?? null,
      org: c.req.query("org") || undefined,
      lang: c.req.query("lang") || undefined,
      collectionId,
      filter,
      mine: c.req.query("mine") === "1" || c.req.query("mine") === "true",
      page: Number(c.req.query("page") ?? 1),
      limit: Number(c.req.query("limit") ?? 20),
    })
  );
});

export default app;
