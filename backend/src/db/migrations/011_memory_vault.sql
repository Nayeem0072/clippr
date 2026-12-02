-- Personal access tokens and OAuth access tokens for API / MCP clients (e.g. Claude).
-- Only a SHA-256 hash of the token is stored; the raw token is shown to the user once.
CREATE TABLE IF NOT EXISTS api_tokens (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         TEXT    NOT NULL,
  token_hash   TEXT    NOT NULL UNIQUE,
  prefix       TEXT    NOT NULL,
  kind         TEXT    NOT NULL DEFAULT 'pat' CHECK (kind IN ('pat', 'oauth')),
  client_id    TEXT,
  expires_at   INTEGER,
  last_used_at INTEGER,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_api_tokens_user ON api_tokens(user_id);

-- Each user's memory vault: the "memory" collection Claude writes notes into, and the
-- auto-maintained "Memory Index" paste listing them. Kept by id so renames don't break it.
CREATE TABLE IF NOT EXISTS memory_vault (
  user_id           INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  collection_id     INTEGER REFERENCES collections(id) ON DELETE SET NULL,
  index_document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL
);

-- Topic / tags / one-line summary of a memory note, used to build the grouped index.
CREATE TABLE IF NOT EXISTS memory_entries (
  document_id INTEGER PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic       TEXT,
  tags        TEXT    NOT NULL DEFAULT '[]',
  summary     TEXT,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_memory_entries_user ON memory_entries(user_id);
