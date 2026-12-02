# Clippr

One place for the bits your team keeps sharing. Paste code, configs, notes and diagrams, share them with a link, and keep them in groups.

## Features

**Pastes**
- Syntax highlighting for 30 languages, applied on save, plus rendered Markdown
- **Diagram pastes**: draw boxes, arrows and text with a built-in [Excalidraw](https://excalidraw.com) canvas, edit them later, and export as PNG or SVG. Switch a new paste between text and drawing with the icon in the editor's corner
- **Checklist pastes**: a to-do list you tick off straight from the paste page, no edit mode needed. Group members can tick items on group checklists too
- A code editor with optional Vim keybindings (Settings)
- Who can see a paste: **public**, **group** (members only) or **private** (you and the people you share it with)
- Link previews: shared links show the code or the drawing as an image in Slack, chat apps and social sites

**Finding and sharing**
- Search (`/search`): full-text search across pastes by title, code, diagram label or to-do, with results as you type and this week's most viewed public pastes underneath
- Send a paste straight to another user; it shows up in their **Shared** inbox with a notification
- Save the pastes you keep coming back to
- Profile pages at `/<handle>`
- Command palette with <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd>

**Mux**
- A tmux-style workspace (`/mux`): split the screen into panes and view or edit several pastes, including diagrams, side by side
- Your layout is kept per browser, and saving warns you if the paste was changed somewhere else

**Groups**
- Public or private groups with owner, admin and member roles
- Invite links, and join requests for private groups

**Claude memory vault (MCP)**
- Connect Claude (Claude Code, claude.ai, Claude Desktop, mobile) to clippr over [MCP](https://modelcontextprotocol.io). Claude saves notes about your work as private Markdown pastes in a **memory** collection and keeps a **Memory Index** paste that lists them grouped by topic
- Claude can also search and read every paste and collection you can see, edit pastes you can edit, and publish a paste when you ask
- See [Use clippr as Claude's memory](#use-clippr-as-claudes-memory) below

**Everywhere**
- Twelve colour themes (six dark, six light), picked from the palette icon in the menu
- Works on phones: a bottom navigation bar with a More menu, and a touch-friendly drawing toolbar
- A collapsible sidebar on desktop

## Stack

- **Backend**: [Hono](https://hono.dev) on Bun (local and Docker) or Node (Vercel), libSQL / SQLite with FTS5 search, JWT auth, [Shiki](https://shiki.style) highlighting, OG images rendered with resvg
- **Frontend**: React + Vite + TypeScript, TanStack Query, CodeMirror, Excalidraw (loaded only when a diagram is shown)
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

Start the API and the frontend in two terminals:

```bash
bun run dev:backend    # API on http://localhost:3001 (runs migrations first)
bun run dev:frontend   # app on http://localhost:5173, proxies /api to the backend
```

## Use clippr as Claude's memory

clippr runs an MCP server at `/api/mcp`. Open **Settings → Connect Claude** for copy-ready values.

**claude.ai, Claude Desktop, mobile**: in Claude, go to Settings → Connectors → *Add custom connector* and enter `https://<your-clippr>/api/mcp`. Claude opens clippr to sign in and asks you to allow access (OAuth).

**Claude Code**: create a token in Settings, then

```bash
claude mcp add --transport http clippr https://<your-clippr>/api/mcp --header "Authorization: Bearer clp_..."
```

(or leave out `--header` and run `/mcp` in Claude Code to sign in with OAuth).

The server tells Claude to read the memory index at the start of a task and save a note after meaningful work. To make that more reliable, paste the instructions shown in Settings into your `CLAUDE.md` or a claude.ai project's instructions.

| Tool | What it does |
|---|---|
| `memory_index` | Reads the Memory Index (creates the `memory` collection on first use). Up to 30 notes it returns everything; above that, a list of topics with counts. Pass `topic` (`"projects/clippr"` or just `"clippr"`; case, `-`, `_` and spaces are ignored) for one topic's notes |
| `save_memory` / `update_memory` | Adds a private Markdown note with a topic (`projects/clippr` nests), tags and a summary, or replaces/appends to one; the index is rebuilt. A topic that matches an existing one apart from case/punctuation (`projects/email` vs `projects/e-mail`) is filed under the existing spelling |
| `search` | Full-text search, optionally in one collection (`"memory"`), only your pastes, or one language |
| `read_paste`, `list_collections`, `list_collection`, `list_recent_pastes` | Read pastes and browse collections |
| `publish_paste` | Creates a paste (public by default, or private / group) and returns the link |
| `update_paste` | Edits a paste you may edit, with conflict detection |

Revoke tokens and connected apps in Settings at any time.

## Testing

```bash
cd backend && bun test              # backend unit and API tests (uses a temporary database)
cd frontend && bun test src/lib     # frontend unit tests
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
