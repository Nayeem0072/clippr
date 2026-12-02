-- Minimal OAuth 2.1 authorization server so MCP clients (claude.ai custom connectors) can
-- connect without a hand-copied token. Clients register dynamically (RFC 7591).
CREATE TABLE IF NOT EXISTS oauth_clients (
  client_id     TEXT PRIMARY KEY,
  client_name   TEXT,
  redirect_uris TEXT NOT NULL, -- JSON array
  created_at    INTEGER NOT NULL DEFAULT (unixepoch())
);

-- One-time authorization codes (PKCE S256 only), valid for a few minutes.
CREATE TABLE IF NOT EXISTS oauth_codes (
  code_hash      TEXT PRIMARY KEY,
  client_id      TEXT    NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  redirect_uri   TEXT    NOT NULL,
  code_challenge TEXT    NOT NULL,
  expires_at     INTEGER NOT NULL
);

-- Refresh tokens. Each grant (one connected client) is tied to its current access token row,
-- so revoking it in Settings (deleting the api_tokens row) also kills the refresh token.
CREATE TABLE IF NOT EXISTS oauth_refresh_tokens (
  token_hash   TEXT PRIMARY KEY,
  client_id    TEXT    NOT NULL REFERENCES oauth_clients(client_id) ON DELETE CASCADE,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  api_token_id INTEGER NOT NULL REFERENCES api_tokens(id) ON DELETE CASCADE,
  expires_at   INTEGER NOT NULL
);
