import { Hono } from "hono";
import { requireAuth } from "../middleware/auth.js";
import { MAX_TOKEN_NAME, createToken, listTokens, revokeToken } from "../lib/apiTokens.js";
import type { Variables } from "../types/index.js";

const app = new Hono<{ Variables: Variables }>();

// Managing tokens needs a real login: a leaked API token must not be able to mint more tokens
// or revoke the owner's other ones.
app.use("*", requireAuth, async (c, next) => {
  if (c.var.authVia !== "session") return c.json({ error: "Sign in to manage API tokens" }, 403);
  await next();
});

// GET /api/tokens — personal access tokens and connected OAuth apps (never the secrets).
app.get("/", async (c) => c.json({ tokens: await listTokens(c.var.user.id) }));

// POST /api/tokens { name } → { token } (shown once)
app.post("/", async (c) => {
  const body = await c.req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name) return c.json({ error: "name is required" }, 400);
  if (name.length > MAX_TOKEN_NAME) return c.json({ error: `name must be at most ${MAX_TOKEN_NAME} characters` }, 400);
  const { id, token } = await createToken(c.var.user.id, name);
  return c.json({ id, name, token }, 201);
});

// DELETE /api/tokens/:id
app.delete("/:id", async (c) => {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || !(await revokeToken(c.var.user.id, id))) return c.json({ error: "Not found" }, 404);
  return c.json({ ok: true });
});

export default app;
