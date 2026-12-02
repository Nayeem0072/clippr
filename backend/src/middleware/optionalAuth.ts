import { createMiddleware } from "hono/factory";
import { authenticate } from "./auth.js";
import type { AuthUser } from "../types/index.js";

// Sets c.var.user if authenticated, but does not block unauthenticated requests
export const optionalAuth = createMiddleware<{ Variables: { user: AuthUser | null; authVia?: "session" | "token" } }>(
  async (c, next) => {
    const auth = await authenticate(c);
    c.set("user", auth?.user ?? null);
    if (auth) c.set("authVia", auth.via);
    await next();
  }
);
