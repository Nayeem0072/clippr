-- Who has a paste open in an editor right now. Editors send a heartbeat every few seconds;
-- a row counts as "editing" while last_seen is recent (see routes/documents.ts). Kept in the DB
-- because serverless instances don't share memory.
CREATE TABLE IF NOT EXISTS document_editors (
  doc_id    INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_seen INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (doc_id, user_id)
);
