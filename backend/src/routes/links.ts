import { Hono } from "hono";
import { db } from "../db/client.js";
import { optionalAuth } from "../middleware/optionalAuth.js";
import { MAX_REQUEST_MESSAGE, MAX_REQUEST_NAME, addRequest, findByKey } from "../lib/secretLinks.js";

// What visitors can do with a secret link. The owner's side is /api/documents/:slug/link.
const app = new Hono();

app.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});

// GET /api/links/:key — the paste while the link is open; only its title and owner once it has expired.
app.get("/:key", async (c) => {
  const found = await findByKey(c.req.param("key"));
  if (!found) return c.json({ error: "This link doesn't work" }, 404);
  const { doc, expires_at, open } = found;
  const owner = await db
    .query<{ handle: string; display_name: string | null }, [number]>("SELECT handle, display_name FROM users WHERE id = ?")
    .get(doc.owner_id);
  const base = { title: doc.title, owner, expires_at };
  if (!open) return c.json({ open: false, ...base });
  const { content, language, highlighted_html, updated_at } = doc;
  return c.json({ open: true, ...base, doc: { content, language, highlighted_html, updated_at } });
});

// POST /api/links/:key/requests { name?, message? } — ask the owner to open an expired link again.
app.post("/:key/requests", optionalAuth, async (c) => {
  const me = c.var.user;
  const found = await findByKey(c.req.param("key"));
  if (!found) return c.json({ error: "This link doesn't work" }, 404);
  if (found.open) return c.json({ error: "This link is open already. Reload the page to see the paste" }, 409);
  if (me?.id === found.doc.owner_id) return c.json({ error: "This is your own paste. Open its link again from the paste's page" }, 400);

  const body = await c.req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!me && !name) return c.json({ error: "Your name is required" }, 400);
  if (name.length > MAX_REQUEST_NAME) return c.json({ error: `Name can be up to ${MAX_REQUEST_NAME} characters` }, 400);
  if (message.length > MAX_REQUEST_MESSAGE) return c.json({ error: `Message can be up to ${MAX_REQUEST_MESSAGE} characters` }, 400);

  const added = await addRequest(found.doc, me ? { userId: me.id } : { name }, message || null);
  if (!added) return c.json({ error: "The owner already has many requests for this paste" }, 429);
  return c.json({ ok: true }, 201);
});

export default app;
