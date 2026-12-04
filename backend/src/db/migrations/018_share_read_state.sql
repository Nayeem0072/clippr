-- Library: a paste shared privately with you is unread until you open it, like a send
-- (lib/library.ts). Shares made before this are treated as already read, so nobody gets a
-- badge for old shares.
ALTER TABLE document_shares ADD COLUMN read_at INTEGER;
UPDATE document_shares SET read_at = created_at;
CREATE INDEX IF NOT EXISTS idx_shares_unread ON document_shares(user_id, read_at) WHERE read_at IS NULL;
