import type { Context } from "hono";

/** Where the web app lives, for links to pastes (production: FRONTEND_URL). */
export function siteUrl(): string {
  return (process.env.FRONTEND_URL || "http://localhost:5173").replace(/\/$/, "");
}

export function pasteUrl(slug: string): string {
  return `${siteUrl()}/docs/${slug}`;
}

/**
 * The public origin API clients reach us at (OAuth issuer, MCP resource). On Vercel the app and
 * the API share FRONTEND_URL; locally (no FRONTEND_URL) it's whatever host the request came to.
 */
export function apiOrigin(c: Context): string {
  return (process.env.FRONTEND_URL || new URL(c.req.url).origin).replace(/\/$/, "");
}
