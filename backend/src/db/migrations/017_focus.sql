-- Focus list: which pastes each user is busy with right now (lib/focus.ts).
-- document_activity records who opened, edited or commented on which paste, and when. Scores
-- decay with a 3-day half-life, so rows older than ~30 days are pruned as new ones are written.
CREATE TABLE IF NOT EXISTS document_activity (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  doc_id  INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  kind    TEXT    NOT NULL CHECK (kind IN ('view', 'edit', 'comment')),
  at      INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_activity_user ON document_activity(user_id, at);
CREATE INDEX IF NOT EXISTS idx_activity_doc  ON document_activity(doc_id, at);

-- Pins put a paste at the top of the user's focus list until expires_at (NULL = until unpinned).
CREATE TABLE IF NOT EXISTS document_pins (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  doc_id     INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  pinned_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  expires_at INTEGER,
  PRIMARY KEY (user_id, doc_id)
);
CREATE INDEX IF NOT EXISTS idx_pins_doc ON document_pins(doc_id);
