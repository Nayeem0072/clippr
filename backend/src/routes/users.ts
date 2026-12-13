import { Hono } from "hono";
import { db } from "../db/client.js";
import { requireAuth } from "../middleware/auth.js";
import { optionalAuth } from "../middleware/optionalAuth.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import { pageParams } from "../lib/pagination.js";
import { parseListFilter } from "../lib/listFilters.js";
import { pinToProfile, profileDocs, profileKindCounts, profilePins, reorderProfilePins, unpinFromProfile } from "../lib/profile.js";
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

// PUT /api/users/me/pins { slugs } — reorder profile pins: these first, in this order.
app.put("/me/pins", requireAuth, async (c) => {
  const body = await c.req.json().catch(() => null);
  const slugs = body?.slugs;
  if (!Array.isArray(slugs) || slugs.length > 50 || slugs.some((s) => typeof s !== "string"))
    return c.json({ error: "slugs must be a list of paste slugs" }, 400);
  const r = await reorderProfilePins(c.var.user!.id, slugs);
  if (!r.ok) return c.json({ error: r.error }, r.status);
  return c.json({ pins: await profilePins(c.var.user!.id, c.var.user!.id) });
});

// PUT /api/users/me/pins/:slug — pin one of your public or group pastes to your profile.
app.put("/me/pins/:slug", requireAuth, async (c) => {
  const r = await pinToProfile(c.var.user!.id, c.req.param("slug"));
  if (!r.ok) return c.json({ error: r.error }, r.status);
  return c.json({ pins: await profilePins(c.var.user!.id, c.var.user!.id) });
});

// DELETE /api/users/me/pins/:slug — unpin it (idempotent).
app.delete("/me/pins/:slug", requireAuth, async (c) => {
  if (!(await unpinFromProfile(c.var.user!.id, c.req.param("slug")))) return c.json({ error: "Not found" }, 404);
  return c.json({ pins: await profilePins(c.var.user!.id, c.var.user!.id) });
});

// GET /api/users/:handle?q=&kind=&privacy=&page=&limit= — a profile: the user, their profile pins,
// counts by kind, and one page of their pastes the caller can see (public, plus group pastes of
// the caller's groups; never private), most recently updated first.
app.get("/:handle", optionalAuth, async (c) => {
  const { handle } = c.req.param();
  const user = await getByHandle.get(handle);
  if (!user) return c.json({ error: "User not found" }, 404);

  const me = c.var.user;
  const viewerId = me?.id ?? null;
  const p = pageParams((k) => c.req.query(k), { defaultLimit: 30, maxLimit: 100 });
  const filter = parseListFilter((k) => c.req.query(k));
  if ("error" in filter) return c.json({ error: filter.error }, 400);
  const q = (c.req.query("q") ?? "").trim().slice(0, 200);

  const [{ items: docs, meta }, pins, kind_counts] = await Promise.all([
    profileDocs(user.id, viewerId, { filter, q, page: p }),
    profilePins(user.id, viewerId),
    profileKindCounts(user.id, viewerId),
  ]);

  // Don't expose email to others
  const profile = me?.id === user.id
    ? user
    : { id: user.id, handle: user.handle, display_name: user.display_name, bio: user.bio, avatar_url: user.avatar_url, created_at: user.created_at };

  return c.json({ user: profile, pins, kind_counts, docs, ...meta });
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
