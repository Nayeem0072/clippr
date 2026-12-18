# Daily planner days come from the client's date, and carry-over is worked out at read time

**Status:** Proposed · **Date:** 2026-12-19

## Context
The daily planner (`/planner`) is one to-do list per user. At midnight, today's list becomes a
previous day, and its unchecked tasks start the next day. "Midnight" is the user's, not the
server's: the server knows no time zones, and Vercel runs no scheduled jobs for us. A past day
must show what was done and what was carried over, and stays read-only.

## Decision
- Every planner call sends `date`, the user's local date as `YYYY-MM-DD`. The server accepts it
  only within one day of its own UTC date (`todayError` in `backend/src/lib/planner.ts`).
- A task is one row in `planner_tasks` with `first_day`, `done_day` and `dropped_day`. It is on
  every day from `first_day` until the day it is done (included) or dropped (excluded). Nothing
  is copied at midnight: carry-over falls out of these dates when a day is read.
- `GET /api/planner/days` builds the list of past days with a recursive CTE and pages it in SQL.
- Today's list and one past day's list are not paged: today's list is capped at 500 tasks
  (`MAX_PLANNER_TASKS`), like a checklist, and the client needs the whole list to reorder it.
- A carried-over task can't be deleted, which would take it off the past days too. It is
  dropped instead (`POST /api/planner/tasks/:id/drop`), with an optional note.

## Alternatives considered
| Option | Why not |
|---|---|
| Snapshot each day at midnight (a job copies unchecked tasks) | Needs a scheduler and each user's time zone; a missed run loses a day. |
| Store each user's time zone and use the server's clock | Wrong when someone travels; one more setting to keep. |
| One row per task per day | Rows grow with every day a task is carried over, for no extra information. |
| Page today's list | Drag-to-reorder needs the whole list; 500 tasks a day is already far past real use. |

## Consequences
- No jobs, no time-zone setting; a day rolls over the moment the client's date changes.
- The client can choose any date within a day of the server's, so it could tick a task on
  "yesterday" by sending that date. Past days are read-only in the UI only.
- Reading past days walks each task over the days it was on the list, so the cost grows with
  task-days, not days × tasks. Revisit if it gets slow (an index on `(user_id, first_day)` exists).
- Editing a task's text changes it on every past day too, since there is one row; there is no
  text editing yet.
