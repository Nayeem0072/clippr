-- Comments on pastes, one level of threading (a reply's parent is always a top-level comment).
-- Resolving applies to a whole thread and is stored on the top-level comment.
-- via = 'claude' when posted through the MCP server. mentions_claude marks comments that ask
-- Claude to do something ("@claude add an item for …"); list_comments(for_claude) finds them.
CREATE TABLE IF NOT EXISTS document_comments (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_id          INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  author_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id       INTEGER REFERENCES document_comments(id) ON DELETE CASCADE,
  body            TEXT    NOT NULL,
  via             TEXT    NOT NULL DEFAULT 'web' CHECK (via IN ('web', 'claude')),
  mentions_claude INTEGER NOT NULL DEFAULT 0,
  resolved_at     INTEGER,
  resolved_by     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  edited_at       INTEGER,
  created_at      INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_comments_doc ON document_comments(doc_id, created_at);
CREATE INDEX IF NOT EXISTS idx_comments_parent ON document_comments(parent_id);
CREATE INDEX IF NOT EXISTS idx_comments_claude ON document_comments(doc_id) WHERE mentions_claude = 1;

-- Bell notifications for comments: the paste owner (new comment), the thread's starter (reply),
-- and @mentioned people. One per user per comment.
CREATE TABLE IF NOT EXISTS comment_notifications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  comment_id INTEGER NOT NULL REFERENCES document_comments(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason     TEXT    NOT NULL CHECK (reason IN ('comment', 'reply', 'mention')),
  read_at    INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE (comment_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_comment_notifications_user ON comment_notifications(user_id, read_at);
