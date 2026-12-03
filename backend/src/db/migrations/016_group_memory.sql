-- Shared memory vaults, one per group: a group collection (default name "memory") of group
-- Markdown notes any member's Claude can read and add to, plus an auto-maintained group
-- "Memory Index" paste. Same shape as memory_vault (011), keyed by group instead of user.
CREATE TABLE IF NOT EXISTS group_memory_vault (
  group_id          INTEGER PRIMARY KEY REFERENCES groups(id) ON DELETE CASCADE,
  collection_id     INTEGER REFERENCES collections(id) ON DELETE SET NULL,
  index_document_id INTEGER REFERENCES documents(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_group_memory_vault_collection ON group_memory_vault(collection_id);
