import { Hono, type Context } from "hono";
import { customAlphabet } from "nanoid";
import { db } from "../db/client.js";
import { requireAuth } from "../middleware/auth.js";
import { newSecret, sha256 } from "../lib/apiTokens.js";
import { apiOrigin, siteUrl } from "../lib/siteUrl.js";
import type { Variables } from "../types/index.js";

/**
 * A minimal OAuth 2.1 authorization server, so MCP clients (claude.ai / Claude Desktop custom
 * connectors, Claude Code's /mcp login) can connect to /api/mcp without a hand-copied token:
 *
 *  1. client discovers us via /.well-known/oauth-protected-resource → /.well-known/oauth-authorization-server
 *  2. registers itself (POST /api/oauth/register, RFC 7591; public clients, no secret)
 *  3. sends the user to GET /api/oauth/authorize (PKCE S256 required), which hands over to the
 *     web app's consent page /oauth/authorize; the signed-in user approves there
 *     (POST /api/oauth/approve) and is redirected back with a one-time code
 *  4. exchanges the code (POST /api/oauth/token) for a 1-hour `clp_` access token + a refresh token.
 *
 * Access tokens are api_tokens rows (kind 'oauth'), so they show up in Settings and revoking one
 * there disconnects the client (its refresh token goes with it).
 */

export const ACCESS_TOKEN_TTL = 3600;
const REFRESH_TOKEN_TTL = 90 * 24 * 3600;
const CODE_TTL = 600;
const SCOPE = "clippr";
const clientIdGen = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyz", 24);

type Client = { client_id: string; client_name: string | null; redirect_uris: string };

const now = () => Math.floor(Date.now() / 1000);

/** https anywhere; plain http only for loopback (native/CLI clients like Claude Code). */
export function isAllowedRedirectUri(uri: unknown): uri is string {
  if (typeof uri !== "string" || uri.length > 2000) return false;
  let u: URL;
  try { u = new URL(uri); } catch { return false; }
  if (u.hash) return false;
  if (u.protocol === "https:") return true;
  return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
}

/** base64url(SHA-256(verifier)), the PKCE S256 transform. */
export async function pkceChallenge(verifier: string): Promise<string> {
  const buf = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  let bin = "";
  for (const b of buf) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function getClient(clientId: unknown): Promise<(Client & { uris: string[] }) | null> {
  if (typeof clientId !== "string" || !clientId) return null;
  const row = await db.query<Client, [string]>("SELECT client_id, client_name, redirect_uris FROM oauth_clients WHERE client_id = ?").get(clientId);
  if (!row) return null;
  let uris: string[] = [];
  try { uris = JSON.parse(row.redirect_uris); } catch { /* ignore */ }
  return { ...row, uris };
}

function withParams(uri: string, params: Record<string, string | undefined>): string {
  const u = new URL(uri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v);
  return u.toString();
}

// ── Discovery (mounted at the site root, see app.ts) ─────────────────────────────────────────

export const wellKnownRoutes = new Hono();

const protectedResource = (c: Context) =>
  c.json({
    resource: `${apiOrigin(c)}/api/mcp`,
    authorization_servers: [apiOrigin(c)],
    bearer_methods_supported: ["header"],
    scopes_supported: [SCOPE],
    resource_name: "clippr",
  });

const authorizationServer = (c: Context) => {
  const o = apiOrigin(c);
  return c.json({
    issuer: o,
    authorization_endpoint: `${o}/api/oauth/authorize`,
    token_endpoint: `${o}/api/oauth/token`,
    registration_endpoint: `${o}/api/oauth/register`,
    revocation_endpoint: `${o}/api/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [SCOPE],
  });
};

// Clients may ask for the metadata with the resource path appended (RFC 9728 / RFC 8414).
wellKnownRoutes.get("/oauth-protected-resource", protectedResource);
wellKnownRoutes.get("/oauth-protected-resource/*", protectedResource);
wellKnownRoutes.get("/oauth-authorization-server", authorizationServer);
wellKnownRoutes.get("/oauth-authorization-server/*", authorizationServer);

// ── OAuth endpoints (/api/oauth) ─────────────────────────────────────────────────────────────

export const oauthRoutes = new Hono<{ Variables: Variables }>();

/** Token endpoint errors (RFC 6749 §5.2). */
const oauthError = (c: Context, error: string, description: string, status: 400 | 401 = 400) => {
  c.header("Cache-Control", "no-store");
  return c.json({ error, error_description: description }, status);
};

async function readParams(c: Context): Promise<Record<string, string>> {
  const ct = c.req.header("content-type") ?? "";
  if (ct.includes("application/json")) {
    const body = await c.req.json().catch(() => null);
    const out: Record<string, string> = {};
    if (body && typeof body === "object") for (const [k, v] of Object.entries(body)) if (typeof v === "string") out[k] = v;
    return out;
  }
  const form = await c.req.parseBody().catch(() => ({}));
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(form)) if (typeof v === "string") out[k] = v;
  return out;
}

// POST /api/oauth/register — dynamic client registration (RFC 7591), public clients only.
oauthRoutes.post("/register", async (c) => {
  const body = await c.req.json().catch(() => null);
  const uris = body?.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10 || !uris.every(isAllowedRedirectUri)) {
    return c.json({ error: "invalid_redirect_uri", error_description: "redirect_uris must be https (or http on localhost) URLs" }, 400);
  }
  const name = typeof body?.client_name === "string" ? body.client_name.trim().slice(0, 100) || null : null;
  const clientId = `clippr_${clientIdGen()}`;
  await db.prepare("INSERT INTO oauth_clients (client_id, client_name, redirect_uris) VALUES (?, ?, ?)").run(clientId, name, JSON.stringify(uris));
  return c.json(
    {
      client_id: clientId,
      client_id_issued_at: now(),
      client_name: name ?? undefined,
      redirect_uris: uris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    },
    201
  );
});

type AuthRequest = {
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  code_challenge_method: string;
  state?: string;
  scope?: string;
  resource?: string;
};

/**
 * Validate an authorization request. Problems with the client or redirect_uri can't be sent back
 * to the client (we don't trust the URI), so they come back as `fatal`; the rest go to the client.
 */
async function checkAuthRequest(p: Partial<Record<keyof AuthRequest | "response_type", string | undefined>>) {
  const client = await getClient(p.client_id);
  if (!client) return { fatal: "Unknown client. Remove the connector and add it again." } as const;
  // Exact match against a registered URI; with a single one registered it may be omitted.
  const redirectUri = p.redirect_uri ?? (client.uris.length === 1 ? client.uris[0] : undefined);
  if (!redirectUri || !client.uris.includes(redirectUri)) return { fatal: "redirect_uri doesn't match this client." } as const;
  const fail = (error: string, description: string) =>
    ({ redirect: withParams(redirectUri, { error, error_description: description, state: p.state }) }) as const;
  if (p.response_type !== undefined && p.response_type !== "code") return fail("unsupported_response_type", "Only response_type=code is supported");
  if (!p.code_challenge || !/^[A-Za-z0-9_-]{43,128}$/.test(p.code_challenge)) return fail("invalid_request", "PKCE code_challenge is required");
  if ((p.code_challenge_method ?? "plain") !== "S256") return fail("invalid_request", "code_challenge_method must be S256");
  return { ok: true as const, client, redirectUri };
}

const AUTH_PARAMS = ["response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "state", "scope", "resource"] as const;

// GET /api/oauth/authorize — validate, then hand over to the web app's consent page.
oauthRoutes.get("/authorize", async (c) => {
  const q = Object.fromEntries(AUTH_PARAMS.map((k) => [k, c.req.query(k)]));
  const check = await checkAuthRequest(q);
  if ("fatal" in check) return c.text(`Can't connect to clippr: ${check.fatal}`, 400);
  if ("redirect" in check) return c.redirect(check.redirect!, 302);
  const params = new URLSearchParams();
  for (const k of AUTH_PARAMS) if (q[k] !== undefined) params.set(k, q[k]!);
  params.set("redirect_uri", check.redirectUri);
  return c.redirect(`${siteUrl()}/oauth/authorize?${params}`, 302);
});

// GET /api/oauth/client?client_id=&redirect_uri=&… — what the consent page shows.
oauthRoutes.get("/client", requireAuth, async (c) => {
  const q = Object.fromEntries(AUTH_PARAMS.map((k) => [k, c.req.query(k)]));
  const check = await checkAuthRequest(q);
  if ("fatal" in check) return c.json({ error: check.fatal }, 400);
  if ("redirect" in check) return c.json({ error: "Invalid authorization request", redirect: check.redirect }, 400);
  return c.json({
    client_name: check.client.client_name ?? "An MCP client",
    redirect_host: new URL(check.redirectUri).host,
  });
});

// POST /api/oauth/approve { approve, ...authorization request } → { redirect }
// Needs a real browser session: an API token must not be able to grant itself more access.
oauthRoutes.post("/approve", requireAuth, async (c) => {
  if (c.var.authVia !== "session") return c.json({ error: "Forbidden" }, 403);
  const body = await c.req.json().catch(() => null);
  const p: Record<string, string | undefined> = {};
  for (const k of AUTH_PARAMS) if (typeof body?.[k] === "string") p[k] = body[k];
  const check = await checkAuthRequest(p);
  if ("fatal" in check) return c.json({ error: check.fatal }, 400);
  if ("redirect" in check) return c.json({ redirect: check.redirect });

  if (body?.approve !== true) {
    return c.json({ redirect: withParams(check.redirectUri, { error: "access_denied", error_description: "The user declined", state: p.state }) });
  }
  const code = newSecret("clc_");
  await db.prepare("DELETE FROM oauth_codes WHERE expires_at < ?").run(now());
  await db
    .prepare("INSERT INTO oauth_codes (code_hash, client_id, user_id, redirect_uri, code_challenge, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(await sha256(code), check.client.client_id, c.var.user.id, check.redirectUri, p.code_challenge!, now() + CODE_TTL);
  return c.json({ redirect: withParams(check.redirectUri, { code, state: p.state }) });
});

async function issueTokens(userId: number, client: Client, existingTokenId?: number) {
  const access = newSecret();
  const refresh = newSecret("clr_");
  const expiresAt = now() + ACCESS_TOKEN_TTL;
  await db.transaction(async () => {
    let tokenId = existingTokenId;
    if (tokenId) {
      // Refresh: rotate the secret in place so the grant keeps its row (and place in Settings).
      await db
        .prepare("UPDATE api_tokens SET token_hash = ?, prefix = ?, expires_at = ? WHERE id = ?")
        .run(await sha256(access), access.slice(0, 8), expiresAt, tokenId);
      await db.prepare("DELETE FROM oauth_refresh_tokens WHERE api_token_id = ?").run(tokenId);
    } else {
      const r = await db
        .prepare("INSERT INTO api_tokens (user_id, name, token_hash, prefix, kind, client_id, expires_at) VALUES (?, ?, ?, ?, 'oauth', ?, ?)")
        .run(userId, client.client_name ?? "OAuth app", await sha256(access), access.slice(0, 8), client.client_id, expiresAt);
      tokenId = r.lastInsertRowid;
    }
    await db
      .prepare("INSERT INTO oauth_refresh_tokens (token_hash, client_id, user_id, api_token_id, expires_at) VALUES (?, ?, ?, ?, ?)")
      .run(await sha256(refresh), client.client_id, userId, tokenId, now() + REFRESH_TOKEN_TTL);
  });
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TOKEN_TTL, refresh_token: refresh, scope: SCOPE };
}

// POST /api/oauth/token — authorization_code (with PKCE) and refresh_token grants.
oauthRoutes.post("/token", async (c) => {
  const p = await readParams(c);
  const client = await getClient(p.client_id);
  if (!client) return oauthError(c, "invalid_client", "Unknown client_id", 401);
  c.header("Cache-Control", "no-store");

  if (p.grant_type === "authorization_code") {
    if (!p.code || !p.code_verifier) return oauthError(c, "invalid_request", "code and code_verifier are required");
    const hash = await sha256(p.code);
    const row = await db
      .query<{ client_id: string; user_id: number; redirect_uri: string; code_challenge: string; expires_at: number }, [string]>(
        "SELECT client_id, user_id, redirect_uri, code_challenge, expires_at FROM oauth_codes WHERE code_hash = ?"
      )
      .get(hash);
    // One-time use, whatever happens next.
    if (row) await db.prepare("DELETE FROM oauth_codes WHERE code_hash = ?").run(hash);
    if (!row || row.expires_at < now() || row.client_id !== client.client_id) {
      return oauthError(c, "invalid_grant", "The authorization code is invalid or expired");
    }
    if (p.redirect_uri !== undefined && p.redirect_uri !== row.redirect_uri) return oauthError(c, "invalid_grant", "redirect_uri mismatch");
    if ((await pkceChallenge(p.code_verifier)) !== row.code_challenge) return oauthError(c, "invalid_grant", "PKCE verification failed");
    return c.json(await issueTokens(row.user_id, client));
  }

  if (p.grant_type === "refresh_token") {
    if (!p.refresh_token) return oauthError(c, "invalid_request", "refresh_token is required");
    const row = await db
      .query<{ client_id: string; user_id: number; api_token_id: number; expires_at: number }, [string]>(
        "SELECT client_id, user_id, api_token_id, expires_at FROM oauth_refresh_tokens WHERE token_hash = ?"
      )
      .get(await sha256(p.refresh_token));
    if (!row || row.expires_at < now() || row.client_id !== client.client_id) {
      return oauthError(c, "invalid_grant", "The refresh token is invalid, expired or revoked");
    }
    const grant = await db.query<{ id: number }, [number, number]>("SELECT id FROM api_tokens WHERE id = ? AND user_id = ?").get(row.api_token_id, row.user_id);
    if (!grant) return oauthError(c, "invalid_grant", "This connection was revoked");
    return c.json(await issueTokens(row.user_id, client, grant.id));
  }

  return oauthError(c, "unsupported_grant_type", "grant_type must be authorization_code or refresh_token");
});

// POST /api/oauth/revoke (RFC 7009) — always 200.
oauthRoutes.post("/revoke", async (c) => {
  const p = await readParams(c);
  if (p.token) {
    const hash = await sha256(p.token);
    const refresh = await db.query<{ api_token_id: number }, [string]>("SELECT api_token_id FROM oauth_refresh_tokens WHERE token_hash = ?").get(hash);
    const tokenId =
      refresh?.api_token_id ??
      (await db.query<{ id: number }, [string]>("SELECT id FROM api_tokens WHERE token_hash = ? AND kind = 'oauth'").get(hash))?.id;
    if (tokenId) {
      await db.prepare("DELETE FROM oauth_refresh_tokens WHERE api_token_id = ?").run(tokenId);
      await db.prepare("DELETE FROM api_tokens WHERE id = ?").run(tokenId);
    }
  }
  return c.body(null, 200);
});
