# A secret link opens a private paste for some days, then shows only its title

**Status:** Proposed · **Date:** 2026-12-25

## Context
A paste is public (listed in search and on the profile), for a group, or private. Showing a private
paste to someone without an account meant making it public. Owners want a link that works for a
number of days they choose. After that a visitor should see the title and be able to ask the owner
to open it again.

## Decision
- A secret link belongs to a private paste, at most one each (`document_links`). It isn't a fourth
  privacy level: `documents.privacy` stays `private`, so search, profiles, lists and MCP need no change.
  "Secret link" under who can see a new paste sends `privacy: "private"` with `link_days`.
- The link is `/s/<key>`, 32 random letters and digits. `GET /api/links/:key` returns the paste
  read-only while it is open. Once expired it returns the title, the owner and the closing time.
- The key is checked only in `lib/secretLinks.ts`. `canViewDoc` and `viewableSql` don't know about
  it, so a link never opens comments, history, editing or saving.
- Expiry is worked out on each request (`expires_at > unixepoch()`); there is no job.
- Anyone with an expired link can send a request (`link_requests`), giving a name if they have no
  account. The owner sees it in the bell. Opening the link again keeps the same key, counts the days
  from now, works for everyone who has the link, and deletes the waiting requests.
- Turning the link off, or making the paste public or a group paste, deletes the key for good.

## Alternatives considered
| Option | Why not |
|---|---|
| A fourth `privacy` value | Every query, filter and tool that reads `privacy` would need to handle it, and the column's check constraint would need a table rebuild. |
| Open again only for the person who asked | A visitor without an account can't be recognised later, so each would need a link of their own. |
| Store only a hash of the key | The owner couldn't copy the link again. The same database holds the paste's text, so a leak exposes it either way. |
| Require an account to ask | The link is meant for people without one. |

## Consequences
- Anyone the link is forwarded to can read the paste while it is open, and sees its title after that
  until the link is turned off.
- A name given without an account isn't verified.
- Visitors aren't told when the link opens again; they check the same link.
- A link takes at most 50 waiting requests (`MAX_LINK_REQUESTS`), and one user, or one IP address
  without an account, can send 5 an hour for it. Someone using many addresses could still fill the
  50; the owner can dismiss requests or open or turn off the link.
- Requests nobody answers are deleted after 90 days, the next time someone asks or the owner looks.
- Requests must be `application/json`, so another website can't send one with a visitor's cookie.
- `/s/<key>` pages are sent with `X-Robots-Tag: noindex` on Vercel; a self-hosted proxy has to add it.
- Assumed load (no figure was given): a team-sized site, with a few hundred links and tens of visits a minute. A visit is one
  lookup by unique key, and nothing runs in the background. Not load-tested. The bell still builds its
  list in memory, to which each closed link adds at most 50 rows.
- `/s/<key>` is removed from page addresses sent to Vercel Analytics (`scrubAnalyticsUrl`).
