import { Hono, type Context } from "hono";
import { cors } from "./middleware/cors.js";
import { errorHandler } from "./middleware/errorHandler.js";
import authRoutes from "./routes/auth.js";
import userRoutes from "./routes/users.js";
import docRoutes from "./routes/documents.js";
import groupRoutes from "./routes/groups.js";
import searchRoutes from "./routes/search.js";
import sendsRoutes from "./routes/sends.js";
import linkRoutes from "./routes/links.js";
import commentRoutes from "./routes/comments.js";
import savedRoutes from "./routes/saved.js";
import focusRoutes from "./routes/focus.js";
import libraryRoutes from "./routes/library.js";
import collectionRoutes from "./routes/collections.js";
import trendingRoutes from "./routes/trending.js";
import { ogRoutes } from "./routes/og.js";
import tokenRoutes from "./routes/tokens.js";
import plannerRoutes from "./routes/planner.js";
import { oauthRoutes, wellKnownRoutes } from "./routes/oauth.js";
import { mcpRoutes } from "./mcp/server.js";

// The Hono app, shared by the Bun server (src/index.ts) and the Vercel function (api/).
// Migrations are NOT run here: `bun run start` runs them for Docker, and the Vercel
// build command runs them before deploying.
export const app = new Hono();

app.use("*", cors);
app.onError(errorHandler);

app.route("/api/auth", authRoutes);
app.route("/api/users", userRoutes);
app.route("/api/documents", docRoutes);
app.route("/api/groups", groupRoutes);
app.route("/api/search", searchRoutes);
app.route("/api/sends", sendsRoutes);
app.route("/api/links", linkRoutes);
app.route("/api/comments", commentRoutes);
app.route("/api/saved", savedRoutes);
app.route("/api/focus", focusRoutes);
app.route("/api/library", libraryRoutes);
app.route("/api/collections", collectionRoutes);
app.route("/api/trending", trendingRoutes);
app.route("/api/og", ogRoutes);
app.route("/api/tokens", tokenRoutes);
app.route("/api/planner", plannerRoutes);
app.route("/api/oauth", oauthRoutes);
app.route("/api/mcp", mcpRoutes);
// OAuth discovery for MCP clients. vercel.json rewrites /.well-known/* to the function, which
// (like /docs/:slug below) receives the original path.
app.route("/.well-known", wellKnownRoutes);

// Link-preview meta for bots. vercel.json rewrites bot requests for /docs/:slug and
// /join/:code to the API function, but Vercel hands the function the ORIGINAL URL, so
// they arrive here with those paths. Humans never reach these: the SPA rewrite serves
// them index.html.
const forwardToOg = (c: Context, path: string) =>
  ogRoutes.fetch(new Request(new URL(path, c.req.url), c.req.raw));
app.get("/docs/:slug", (c) => forwardToOg(c, `/meta/${encodeURIComponent(c.req.param("slug"))}`));
app.get("/join/:code", (c) => forwardToOg(c, `/meta/invite/${encodeURIComponent(c.req.param("code"))}`));

app.get("/health", (c) => c.json({ ok: true, ts: Date.now() }));
app.get("/api/health", (c) => c.json({ ok: true, ts: Date.now() }));
