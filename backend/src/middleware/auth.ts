import { createMiddleware } from "hono/factory";
import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { verifyJWT } from "../lib/jwt.js";
import { isApiToken, resolveToken } from "../lib/apiTokens.js";
import { db } from "../db/client.js";
import type { Variables, AuthUser } from "../types/index.js";

const getUser = db.query<AuthUser, [number]>(
  "SELECT id, handle, email, display_name, bio, avatar_url, created_at FROM users WHERE id = ?"
);

/**
 * Who is calling: a browser session (JWT in the Bearer header or cookie) or an API client
 * (`clp_` personal access / OAuth token in the Bearer header). Null if neither is valid.
 */
export async function authenticate(c: Context): Promise<{ user: AuthUser; via: "session" | "token" } | null> {
  const authHeader = c.req.header("Authorization");
  const token = (authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null) ?? getCookie(c, "token");
  if (!token) return null;
  if (isApiToken(token)) {
    const user = await resolveToken(token);
    return user ? { user, via: "token" } : null;
  }
  try {
    const payload = await verifyJWT(token);
    const user = await getUser.get(Number(payload.sub));
    return user ? { user, via: "session" } : null;
  } catch {
    return null;
  }
}

export const requireAuth = createMiddleware<{ Variables: Variables }>(async (c, next) => {
  const auth = await authenticate(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);
  c.set("user", auth.user);
  c.set("authVia", auth.via);
  await next();
});
