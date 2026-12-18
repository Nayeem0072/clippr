-- Daily planner: a user's own to-do list for the day. Days are the user's local dates (YYYY-MM-DD,
-- sent by the client). A task is on every day from first_day until the day it is done or dropped.
CREATE TABLE IF NOT EXISTS planner_tasks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text        TEXT    NOT NULL,
  position    INTEGER NOT NULL,
  first_day   TEXT    NOT NULL,
  done_day    TEXT,
  dropped_day TEXT,
  drop_note   TEXT,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX IF NOT EXISTS idx_planner_tasks_user ON planner_tasks(user_id, first_day);
