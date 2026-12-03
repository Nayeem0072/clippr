-- Decision logs: one append-only Markdown paste per project, written by Claude's
-- record_decision tool. Personal logs (group_id NULL) are private to owner_id; group logs are
-- group pastes every member can read and add to. project_key is the project name folded
-- like memory topics (case, "-", "_", ".", spaces ignored), so "Mail-Server" = "mail server".
CREATE TABLE IF NOT EXISTS decision_logs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_id     INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  project_key  TEXT    NOT NULL,
  project_name TEXT    NOT NULL,
  document_id  INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  created_at   INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_decision_logs_personal ON decision_logs(owner_id, project_key) WHERE group_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_decision_logs_group ON decision_logs(group_id, project_key) WHERE group_id IS NOT NULL;
