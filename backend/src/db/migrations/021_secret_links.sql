-- Secret links: anyone with the key can read a private paste until expires_at. One per paste.
CREATE TABLE IF NOT EXISTS document_links (
  doc_id     INTEGER PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
  key        TEXT    NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- Requests to open an expired link again, waiting for the paste's owner. Deleted once answered.
-- requester_id is NULL for visitors without an account, who give a name instead.
CREATE TABLE IF NOT EXISTS link_requests (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id       INTEGER NOT NULL REFERENCES document_links(doc_id) ON DELETE CASCADE,
  owner_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requester_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  name         TEXT,
  message      TEXT,
  read_at      INTEGER,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_link_requests_doc ON link_requests(doc_id, created_at);
CREATE INDEX IF NOT EXISTS idx_link_requests_owner ON link_requests(owner_id, read_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_link_requests_requester ON link_requests(doc_id, requester_id) WHERE requester_id IS NOT NULL;
