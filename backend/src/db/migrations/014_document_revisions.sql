-- Version history: a snapshot of a paste's title and content after each write. `version` is
-- the paste's updated_at at that point (the same number 409 checks and /latest use). Bursts of
-- saves by one person are folded into one revision, and only the newest revisions are kept
-- (lib/revisions.ts). edited_by NULL = a version from before history was recorded.
CREATE TABLE IF NOT EXISTS document_revisions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL,
  title       TEXT    NOT NULL,
  content     TEXT    NOT NULL,
  language    TEXT    NOT NULL,
  edited_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_document_revisions_version ON document_revisions(document_id, version);
