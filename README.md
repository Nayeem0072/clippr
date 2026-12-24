# Clippr

One place for the bits your team keeps sharing. Paste code, configs, notes and diagrams, share them with a link, and keep them in groups.

## Features

**Pastes**
- Syntax highlighting for 30 languages, applied on save
- **Markdown pastes**: write with a live Preview tab; they render as formatted text
- **Diagram pastes**: draw boxes, arrows and text with a built-in [Excalidraw](https://excalidraw.com) canvas, edit them later, and export as PNG or SVG
- **Checklist pastes**: a to-do list you tick off straight from the paste page, no edit mode needed. Group members can tick items on group checklists too
- **Sheet pastes**: small spreadsheets with formulas (`=SUM(B2:B9)`, `AVERAGE`, `MIN`, `MAX`, `COUNT`, `ROUND`, `ABS`, cell references and arithmetic). Edit cells right on the page, select a range to see its sum and average, import a CSV or TSV file, copy as TSV or download as CSV
- Pasting into a new paste guesses the language for you
- A code editor with optional Vim keybindings (Settings)
- Who can see a paste: **public**, **group** (members only) or **private** (you and the people you share it with)
- **Secret links**: let anyone with the link read a private paste, no account needed, for as many days as you choose. After that they see only the title and can ask you to open it again
- **Version history**: every change is kept; compare any two versions and restore an old one
- **Comments** with replies and @mentions, plus notifications when someone comments, replies or mentions you
- **Live refresh**: an open paste updates when someone else saves it, and shows who else is editing. Saving over someone else's newer change warns you instead of overwriting it
- Link previews: shared links show the code, the drawing or the sheet as an image in Slack, chat apps and social sites

**Finding and organising**
- **Activities** (your profile page): the pastes you're busy with right now, ranked by what you and your teammates did lately, with a 3-week activity strip on each. Pin a paste to keep it at the top today, for a week or until you unpin it. A Team activity tab shows where teammates edited or commented
- **Profiles** (`/<handle>`): anyone's public pastes, plus group pastes of groups you share, with search and kind filters. Pin up to 6 of your own to the top (Activities → View public profile)
- **Library** (`/library`): all your pastes plus the ones you saved, and a **Shared** tab with everything people sent or shared with you, unread first
- **Collections**: folders for your own pastes, or shared ones inside a group
- Search (`/search`): full-text search by title, code, diagram label, to-do or sheet cell, with results as you type and this week's most viewed public pastes underneath
- Send a paste straight to another user, or share a private one with specific people
- Command palette with <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd>
- **Daily Planner** (`/planner`): today's to-do list. Tick tasks off and drag them into order. At midnight, unchecked tasks carry over to the next day, and **Previous days** shows how each day ended. A carried-over task is dropped with a reason rather than deleted
- **What's new** (`/whats-new`): a running list of changes

**Mux**
- A tmux-style workspace (`/mux`): split the screen into panes and view or edit several pastes, including diagrams, checklists and sheets, side by side
- Your layout is kept per browser, and saving warns you if the paste was changed somewhere else

**Groups**
- Public or private groups with owner, admin and member roles
- Invite links, invites by handle, and join requests for private groups
- Group pastes and collections every member can see; members can edit group pastes

**Works with Claude (MCP)**
- Connect Claude (Claude Code, claude.ai, Claude Desktop, mobile) to clippr over [MCP](https://modelcontextprotocol.io), with OAuth or an API token
- **Memory**: Claude saves notes about your work as private Markdown pastes and keeps a **Memory Index** grouped by topic. Groups get a shared memory every member's Claude can read and add to
- **Decision logs**: Claude records what you decided, why, and the options considered, one log per project
- **Ask @claude** in a paste's comments: your Claude picks the request up next session, does it and replies in the thread
- **Inbox**: hand things between your devices and Claude sessions
- Claude can also search and read every paste you can see, edit pastes you can edit, tick checklists, read and update your Daily Planner, write sheets, draw diagrams, show what changed in a paste and share pastes when you ask
- See [Use clippr with Claude](#use-clippr-with-claude) below

**Everywhere**
- Eight colour themes (four dark, four light), picked from the palette icon in the menu
- Every list loads a page at a time, so big groups and busy pastes stay quick
- Works on phones: a bottom navigation bar, settings in a bottom sheet, and a touch-friendly drawing toolbar
- An **Android app** (`mobile/`): a thin shell around the website with native file saving, clipboard and pull-to-refresh
- A collapsible sidebar on desktop

## Stack

- **Backend**: [Hono](https://hono.dev) on Bun (local and Docker) or Node (Vercel), libSQL / SQLite with FTS5 search, JWT auth, [Shiki](https://shiki.style) highlighting, OG images rendered with resvg
- **Frontend**: React + Vite + TypeScript, TanStack Query, CodeMirror, Excalidraw (loaded only when a diagram is shown), marked + DOMPurify for Markdown
- **Hosting**: Vercel (frontend and the API as one serverless function) with a [Turso](https://turso.tech) database

## Project layout

```text
backend/     Hono API (src/app.ts), routes, migrations, OG image rendering
frontend/    React app (src/pages, src/components)
api/         Vercel function entry, wraps backend/src/app.ts
mobile/      Android app (Capacitor), built by GitHub Actions; see mobile/README.md
e2e/         Playwright end-to-end tests
```

## Getting started

### Prerequisites

- [Bun](https://bun.sh) 1.0 or newer

### Install

```bash
bun install
```

### Configure

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Set a strong `JWT_SECRET` in `backend/.env`. Locally the backend uses a SQLite file (`DB_PATH`); set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` to use Turso instead.

### Run

```bash
bun run dev            # both at once
```

or start them in two terminals:

```bash
bun run dev:backend    # API on http://localhost:3001 (runs migrations first)
bun run dev:frontend   # app on http://localhost:5173, proxies /api to the backend
```

## Use clippr with Claude

clippr runs an MCP server at `/api/mcp`. Open **Settings → Connect Claude** for copy-ready values.

**claude.ai, Claude Desktop, mobile**: in Claude, go to Settings → Connectors → *Add custom connector* and enter `https://<your-clippr>/api/mcp`. Claude opens clippr to sign in and asks you to allow access (OAuth).

**Claude Code**: create a token in Settings, then

```bash
claude mcp add --transport http clippr https://<your-clippr>/api/mcp --header "Authorization: Bearer clp_..."
```

(or leave out `--header` and run `/mcp` in Claude Code to sign in with OAuth).

The server tells Claude to read the memory index at the start of a task, to save a note as each piece of work lands (a commit, a pull request, something merged or finished), and to record decisions when you settle them. It also passes on any open @claude requests you left in comments. To make this more reliable, paste the instructions shown in Settings into your `CLAUDE.md` or a claude.ai project's instructions.

| Area | Tools |
|---|---|
| Memory | `memory_index` (the index; pass `topic` for one topic, `group` for a group's shared memory), `save_memory`, `update_memory` |
| Decisions | `record_decision`, `list_decisions` |
| Pastes | `search`, `read_paste`, `list_recent_pastes`, `publish_paste` (public by default), `update_paste` (with conflict detection) |
| Collections and groups | `list_collections`, `list_collection`, `list_groups`, `list_group_pastes` |
| Checklists | `check_items`, `add_checklist_items` |
| Sheets | `write_sheet`, `set_cells` (A1 names), `append_rows` |
| Diagrams | `draw_diagram` (nodes and edges, laid out for you) |
| History | `paste_history`, `diff_paste` (e.g. what changed since Monday), `restore_paste_version` |
| Comments | `list_comments` (`for_claude: true` for open @claude requests), `add_comment` |
| Sharing and inbox | `share_paste`, `list_received`, `send_to_inbox`, `read_inbox`, `inbox_done` |
| Focus | `list_focus` (what you're busy with right now) |
| Daily Planner | `planner_today`, `planner_add`, `planner_check` (by number or text), `planner_past` (earlier days, or one day's tasks) |

Revoke tokens and connected apps in Settings at any time.

## API

The backend serves JSON under `/api`. Signed-in calls send `Authorization: Bearer <token>`. Every list takes `?page=` and `?limit=` and returns `page`, `limit`, `total` and `has_more`. Endpoints are added to this table as they are added or changed.

| Method | Path | Who may call it | What it does |
|---|---|---|---|
| `GET` | `/api/users/:handle` | Anyone | A profile: the user, their profile `pins`, `kind_counts` and a page of `docs`. Lists public pastes, plus group pastes of groups the caller is in (with `group_name`, `group_slug`); never private ones. Takes `?q=` (title and text), `?kind=` and `?privacy=` |
| `PUT` | `/api/users/me/pins/:slug` | Signed in, the paste's owner | Pins a public or group paste to your profile, at the end. Up to 6 (409 past that; 400 for a private paste, 403 for someone else's). Returns `{ pins }` |
| `DELETE` | `/api/users/me/pins/:slug` | Signed in | Unpins a paste from your profile. Returns `{ pins }` |
| `PUT` | `/api/users/me/pins` | Signed in | Reorders your profile pins: body `{ slugs }`, the slugs in their new order first (each one of your pins, at most once). Returns `{ pins }` |
| `POST` | `/api/documents` | Signed in | Creates a paste. With `privacy: "private"`, `link_days` (1–365) also makes a secret link |
| `PUT` | `/api/documents/:slug/link` | Signed in, the paste's owner | Opens the paste's secret link for body `{ days }` (1–365) from now, creating it if there is none, and clears the waiting requests. 400 unless the paste is private. Returns `{ link: { key, expires_at } }`; the page is `/s/<key>`. The owner also gets `link` in `GET /api/documents/:slug` |
| `DELETE` | `/api/documents/:slug/link` | Signed in, the paste's owner | Turns the secret link off for good |
| `GET` | `/api/documents/:slug/link/requests` | Signed in, the paste's owner | A page of the people asking to open the link again: `{ requests: [{ id, handle, name, message, created_at }] }` (`handle` is null without an account). Marks them read |
| `DELETE` | `/api/documents/:slug/link/requests/:id` | Signed in, the paste's owner | Dismisses a request |
| `GET` | `/api/links/:key` | Anyone with the link | `open: true` with the title, owner, `expires_at` and `doc` while the link is open; `open: false` without `doc` once it has expired. 404 if it was turned off |
| `POST` | `/api/links/:key/requests` | Anyone with the link | Asks the owner to open an expired link again: body `{ name?, message? }` (`name` required without an account). JSON only (415 otherwise). 409 while the link is open, 429 past 50 waiting requests or 5 an hour from one person |
| `GET` | `/api/planner?date=` | Signed in | Your Daily Planner tasks for `date` (your local date, `YYYY-MM-DD`, within a day of the server's): new, carried over and done today, in your order. Each task has `id`, `text`, `done`, `first_day`, `dropped_day`, `drop_note` |
| `POST` | `/api/planner/tasks` | Signed in | Adds a task to the end of today's list: body `{ date, text }` (1–500 characters; at most 500 tasks on today's list). Returns `{ task }` (201) |
| `PATCH` | `/api/planner/tasks/:id` | Signed in, the task's owner | Ticks or unticks a task on today's list: body `{ date, done }`. 404 for someone else's task, 409 if it isn't on today's list |
| `DELETE` | `/api/planner/tasks/:id?date=` | Signed in, the task's owner | Deletes a task added today. 409 for a carried-over task, which is dropped instead |
| `POST` | `/api/planner/tasks/:id/drop` | Signed in, the task's owner | Takes a carried-over task off today's list: body `{ date, note? }` (note up to 500 characters). Past days keep it, with `dropped_day` and `drop_note` |
| `PUT` | `/api/planner/order` | Signed in | Reorders today's list: body `{ ids }`, your task ids top first. 404 if any id isn't yours |
| `GET` | `/api/planner/days?date=` | Signed in | A page of your past days that had tasks, newest first: `{ days: [{ day, total, done }] }` |
| `GET` | `/api/planner/days/:day?date=` | Signed in | One past day's tasks as they ended that day (`done` = ticked that day). 400 for today or later |

## Testing

```bash
cd backend && bun test              # backend unit and API tests (uses a temporary database)
cd frontend && bun test            # frontend unit tests
bun run test:e2e                    # Playwright end-to-end tests (needs both dev servers running)
```

Backend route changes come with tests; see [CLAUDE.md](CLAUDE.md) for the conventions used in this repo.

## Deploy

Everything runs on **Vercel** with a **Turso** database:

1. Create the database: `turso db create <name>`, then `turso db tokens create <name>`.
2. Import the repo into Vercel with the **repository root** as the project root (not `frontend/`). `vercel.json` sets the install and build commands, the output folder and the API rewrites.
3. Set the environment variables on Vercel: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `JWT_SECRET`, `FRONTEND_URL` (your production URL) and `NODE_ENV=production`. Leave `VITE_API_URL` unset, since the API is served from the same origin at `/api`.
4. Deploy. Migrations run during the build (`bun run migrate`).

Give preview deployments their own Turso database: migrations run on every build, so a branch should never migrate the production database.

### Self-hosting with Docker

```bash
docker compose up -d --build
```

This runs the backend with a local SQLite file. Set `DB_PATH=/data/pastebin.db` in `.env` so the database lives on the mounted volume and survives rebuilds.
