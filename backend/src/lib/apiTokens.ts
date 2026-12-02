import { customAlphabet } from "nanoid";
import { db } from "../db/client.js";
import type { AuthUser } from "../types/index.js";

/**
 * API tokens for non-browser clients (Claude via MCP, scripts). Raw tokens look like
 * `clp_<40 chars>`; only their SHA-256 hash is stored, so a DB leak doesn't leak tokens.
 * `kind = 'pat'` are personal access tokens made in Settings; `kind = 'oauth'` are short-lived
 * access tokens issued by the OAuth flow (routes/oauth.ts).
 */
export const TOKEN_PREFIX = "clp_";
const randomPart = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ", 40);

export function newSecret(prefix = TOKEN_PREFIX): string {
  return prefix + randomPart();
}

/** Hex SHA-256 (Web Crypto, so it runs on Bun and Node). */
export async function sha256(value: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function isApiToken(raw: string): boolean {
  return raw.startsWith(TOKEN_PREFIX);
}

export const MAX_TOKEN_NAME = 60;

export async function createToken(
  userId: number,
  name: string,
  opts: { kind?: "pat" | "oauth"; clientId?: string | null; expiresAt?: number | null } = {}
): Promise<{ id: number; token: string }> {
  const token = newSecret();
  const result = await db
    .prepare(
      "INSERT INTO api_tokens (user_id, name, token_hash, prefix, kind, client_id, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    )
    .run(userId, name, await sha256(token), token.slice(0, 8), opts.kind ?? "pat", opts.clientId ?? null, opts.expiresAt ?? null);
  return { id: result.lastInsertRowid, token };
}

const findToken = db.query<
  AuthUser & { token_id: number; expires_at: number | null; last_used_at: number | null },
  [string]
>(
  `SELECT u.id, u.handle, u.email, u.display_name, u.bio, u.avatar_url, u.created_at,
          t.id AS token_id, t.expires_at, t.last_used_at
   FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ?`
);

/** The user a raw `clp_` token belongs to, or null if it's unknown, revoked or expired. */
export async function resolveToken(raw: string): Promise<AuthUser | null> {
  if (!isApiToken(raw)) return null;
  const row = await findToken.get(await sha256(raw));
  if (!row) return null;
  const now = Math.floor(Date.now() / 1000);
  if (row.expires_at !== null && row.expires_at <= now) return null;
  // Track usage for the Settings list, but don't write on every request.
  if (row.last_used_at === null || row.last_used_at < now - 60) {
    await db.prepare("UPDATE api_tokens SET last_used_at = ? WHERE id = ?").run(now, row.token_id);
  }
  const { token_id: _t, expires_at: _e, last_used_at: _l, ...user } = row;
  return user;
}

export async function listTokens(userId: number) {
  return db
    .query<
      { id: number; name: string; prefix: string; kind: string; client_id: string | null; last_used_at: number | null; created_at: number },
      [number]
    >(
      `SELECT id, name, prefix, kind, client_id, last_used_at, created_at FROM api_tokens
       WHERE user_id = ? ORDER BY created_at DESC, id DESC`
    )
    .all(userId);
}

/** Deletes the token (and, for OAuth grants, its refresh token via ON DELETE CASCADE). */
export async function revokeToken(userId: number, id: number): Promise<boolean> {
  return db.transaction(async () => {
    // Explicit, in case FK enforcement is off on some database.
    await db.prepare("DELETE FROM oauth_refresh_tokens WHERE api_token_id = ? AND user_id = ?").run(id, userId);
    const r = await db.prepare("DELETE FROM api_tokens WHERE id = ? AND user_id = ?").run(id, userId);
    return r.changes > 0;
  });
}
