import { cors as honoCors } from "hono/cors";
import { createMiddleware } from "hono/factory";

const frontendUrl = process.env.FRONTEND_URL ?? "http://localhost:5173";

/** The web app: one origin, with cookies. */
const appCors = honoCors({
  origin: frontendUrl,
  allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowHeaders: ["Content-Type", "Authorization", "ngrok-skip-browser-warning"],
  credentials: true,
  maxAge: 86400,
});

/**
 * MCP + OAuth endpoints are called by third-party clients (some browser-based, like the MCP
 * Inspector). They authenticate with Bearer tokens only, never cookies, so any origin is fine.
 */
const publicCors = honoCors({
  origin: "*",
  allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
  allowHeaders: ["Content-Type", "Authorization", "Mcp-Protocol-Version", "Mcp-Session-Id", "Last-Event-ID"],
  exposeHeaders: ["WWW-Authenticate", "Mcp-Session-Id"],
  maxAge: 86400,
});

const PUBLIC_PATHS = ["/api/mcp", "/.well-known/", "/api/oauth/register", "/api/oauth/token", "/api/oauth/revoke"];

export const cors = createMiddleware(async (c, next) => {
  const path = c.req.path;
  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(p.endsWith("/") ? p : `${p}/`));
  return isPublic ? publicCors(c, next) : appCors(c, next);
});
