-- Profile pins: pastes a user shows first on their profile page, in their chosen order.
-- Separate from document_pins (the private Focus list).
CREATE TABLE IF NOT EXISTS profile_pins (
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  doc_id    INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  position  INTEGER NOT NULL,
  pinned_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, doc_id)
);
CREATE INDEX IF NOT EXISTS idx_profile_pins_doc ON profile_pins(doc_id);
