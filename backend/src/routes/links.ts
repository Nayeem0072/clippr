import { Hono } from "hono";
import { checkRateLimit } from "../lib/rateLimit.js";
import { optionalAuth } from "../middleware/optionalAuth.js";
import { MAX_REQUESTS_PER_HOUR, MAX_REQUEST_MESSAGE, MAX_REQUEST_NAME, addRequest, findByKey } from "../lib/secretLinks.js";

// What visitors can do with a secret link. The owner's side is /api/documents/:slug/link.
const app = new Hono();

app.use("*", async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});

// GET /api/links/:key — the paste while the link is open; only its title and owner once it has expired.
app.get("/:key", async (c) => {
  const link = await findByKey(c.req.param("key"));
  if (!link) return c.json({ error: "This link doesn't work" }, 404);
  const { title, expires_at, content, language, highlighted_html } = link;
  const base = { title, owner: { handle: link.owner_handle }, expires_at };
  return c.json(link.open ? { open: true, ...base, doc: { content, language, highlighted_html } } : { open: false, ...base });
});

// POST /api/links/:key/requests { name?, message? } — ask the owner to open an expired link again.
app.post("/:key/requests", optionalAuth, async (c) => {
  if (!c.req.header("content-type")?.toLowerCase().startsWith("application/json")) {
    return c.json({ error: "Send the request as application/json" }, 415);
  }
  const me = c.var.user;
  const link = await findByKey(c.req.param("key"));
  if (!link) return c.json({ error: "This link doesn't work" }, 404);
  if (link.open) return c.json({ error: "This link is open already. Reload the page to see the paste" }, 409);
  if (me?.id === link.owner_id) return c.json({ error: "This is your own paste. Open its link again from the paste's page" }, 400);

  const body = await c.req.json().catch(() => null);
  const name = typeof body?.name === "string" ? cleanName(body.name) : "";
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (!me && !name) return c.json({ error: "Your name is required" }, 400);
  if (name.length > MAX_REQUEST_NAME) return c.json({ error: `Name can be up to ${MAX_REQUEST_NAME} characters` }, 400);
  if (message.length > MAX_REQUEST_MESSAGE) return c.json({ error: `Message can be up to ${MAX_REQUEST_MESSAGE} characters` }, 400);

  const who = me ? `user:${me.id}` : `ip:${c.req.header("x-forwarded-for") ?? "unknown"}`;
  if (await checkRateLimit(`link-request:${link.doc_id}:${who}`, 3600, MAX_REQUESTS_PER_HOUR)) {
    return c.json({ error: "You've asked several times already. Try again in an hour" }, 429);
  }
  const added = await addRequest(link, me ? { userId: me.id } : { name }, message || null);
  if (!added) return c.json({ error: "The owner already has many requests for this paste" }, 429);
  return c.json({ ok: true }, 201);
});

/** A typed name without control and text-direction characters, or a leading @ that would make it look like a handle. */
function cleanName(name: string): string {
  return name.replace(/[\p{Cc}\u202A-\u202E\u2066-\u2069]/gu, "").replace(/^[\s@]+/, "").trim();
}

export default app;
