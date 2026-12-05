import { Hono } from "hono";
import { db } from "../db/client.js";
import { requireAuth } from "../middleware/auth.js";
import { optionalAuth } from "../middleware/optionalAuth.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import { pageParams, pagedQuery } from "../lib/pagination.js";
import { listFilterSql, parseListFilter } from "../lib/listFilters.js";
import type { Variables, AuthUser } from "../types/index.js";

const app = new Hono<{ Variables: Variables & { user: AuthUser | null } }>();

const getByHandle = db.query<AuthUser, [string]>(
  "SELECT id, handle, email, display_name, bio, avatar_url, created_at FROM users WHERE handle = ?"
);


// GET /api/users/search?q= — prefix search on handle for autocomplete (a fixed top 8, not paginated)
app.get("/search", requireAuth, async (c) => {
  const q = c.req.query("q") ?? "";
  if (q.length < 1) return c.json({ users: [] });

  const users = await db
    .query<
      { id: number; handle: string; display_name: string | null },
      [string, string]
    >(
      "SELECT id, handle, display_name FROM users WHERE handle LIKE ? OR display_name LIKE ? ORDER BY handle LIMIT 8"
    )
    .all(`${q}%`, `%${q}%`);

  return c.json({ users });
});

// GET /api/users/resolve?q=handle_or_email
app.get("/resolve", requireAuth, async (c) => {
  const q = c.req.query("q");
  if (!q) return c.json({ error: "q is required" }, 400);

  const user = await db
    .query<
      { id: number; handle: string; display_name: string | null; avatar_url: string | null },
      [string, string]
    >(
      "SELECT id, handle, display_name, avatar_url FROM users WHERE handle = ? OR email = ? LIMIT 1"
    )
    .get(q, q);

  if (!user) return c.json({ error: "User not found" }, 404);
  return c.json({ user });
});

// GET /api/users/:handle
app.get("/:handle", optionalAuth, async (c) => {
  const { handle } = c.req.param();
  const user = await getByHandle.get(handle);
  if (!user) return c.json({ error: "User not found" }, 404);

  const me = c.var.user;
  const isSelf = me?.id === user.id;

  // Your own profile lists every paste; others see only public ones. Newest first, paginated,
  // filtered by ?kind= (and, on your own, ?privacy= / ?group=).
  const p = pageParams((k) => c.req.query(k), { defaultLimit: 30, maxLimit: 100 });
  const filter = parseListFilter((k) => c.req.query(k));
  if ("error" in filter) return c.json({ error: filter.error }, 400);
  const f = listFilterSql(filter);
  const { items: docs, meta } = await pagedQuery<{ slug: string; title: string; language: string; privacy?: string; created_at: number }>(
    isSelf
      ? `SELECT d.slug, d.title, d.language, d.privacy, d.created_at FROM documents d WHERE d.owner_id = ?${f.sql} ORDER BY d.created_at DESC, d.id DESC`
      : `SELECT d.slug, d.title, d.language, d.created_at FROM documents d WHERE d.owner_id = ? AND d.privacy = 'public'${f.sql} ORDER BY d.created_at DESC, d.id DESC`,
    [user.id, ...f.args],
    p
  );

  // Don't expose email to others
  const profile = isSelf
    ? user
    : { id: user.id, handle: user.handle, display_name: user.display_name, bio: user.bio, avatar_url: user.avatar_url, created_at: user.created_at };

  return c.json({ user: profile, docs, ...meta });
});

// PATCH /api/users/me
app.patch("/me", requireAuth, async (c) => {
  const me = c.var.user;
  const body = await c.req.json();
  const { display_name, bio, avatar_url, current_password, new_password } = body ?? {};

  const updates: string[] = [];
  const values: (string | null)[] = [];

  if (display_name !== undefined) { updates.push("display_name = ?"); values.push(display_name); }
  if (bio !== undefined) { updates.push("bio = ?"); values.push(bio); }
  if (avatar_url !== undefined) { updates.push("avatar_url = ?"); values.push(avatar_url); }

  if (new_password) {
    if (!current_password) return c.json({ error: "current_password required to change password" }, 400);
    if (new_password.length < 8) return c.json({ error: "Password must be at least 8 characters" }, 400);
    const row = await db.query<{ password_hash: string }, [number]>(
      "SELECT password_hash FROM users WHERE id = ?"
    ).get(me.id);
    const valid = await verifyPassword(current_password, row!.password_hash);
    if (!valid) return c.json({ error: "Current password is incorrect" }, 400);
    const hash = await hashPassword(new_password);
    updates.push("password_hash = ?");
    values.push(hash);
  }

  if (updates.length === 0) return c.json({ error: "Nothing to update" }, 400);

  updates.push("updated_at = unixepoch()");
  await db.prepare(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`).run(...values, me.id);

  const updated = await db.query<AuthUser, [number]>(
    "SELECT id, handle, email, display_name, bio, avatar_url, created_at FROM users WHERE id = ?"
  ).get(me.id);

  return c.json({ user: updated });
});

export default app;
