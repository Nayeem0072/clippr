# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

### Development
```bash
# Run both backend and frontend concurrently
bun run dev

# Run individually
bun run dev:backend    # Hono API on http://localhost:3001
bun run dev:frontend   # Vite dev server on http://localhost:5173 (proxies /api to :3001)
```

### Frontend
```bash
cd frontend
bun run build    # TypeScript check + Vite build → dist/
bun run preview  # Preview production build locally
```

### Backend
```bash
cd backend
bun run start    # Run migrations then start server
bun run migrate  # Run migrations only
```

### Testing
```bash
cd backend
~/.bun/bin/bun test                        # Run all backend tests
~/.bun/bin/bun test src/routes/sends.test.ts  # Run a specific test file
```

Tests use Bun's built-in test runner (`bun:test`) — no server needed. Test files live alongside the source files they cover (`*.test.ts`). `bunfig.toml` preloads `src/test/setup.ts`, which points the shared `db` at a fresh, migrated temp SQLite file, so tests never touch the dev DB or Turso. `src/app.test.ts` drives the real Hono app via `app.fetch` (integration); the older `routes/*.test.ts` files build their own in-memory `bun:sqlite` schemas to test SQL in isolation.

**Testing policy**: whenever a backend route is added or modified, a corresponding `*.test.ts` file must be written or updated. Tests should cover:
- Happy path for each new behaviour
- Filtering/access-control (wrong user sees nothing)
- Edge cases (empty results, declined/accepted states, etc.)

### Docker (self-hosted alternative)
```bash
docker compose up -d --build   # Rebuild and restart backend (data volume persists)
docker compose logs -f backend # Tail logs
```

> **Important**: When self-hosting with Docker, `.env` must set `DB_PATH=/data/pastebin.db` (not `./pastebin.db`). Using a relative path bypasses the mounted volume and the DB will be lost on every rebuild.

## Workflow

### Feature development
When instructed to add a feature, always:
1. Create a new branch off `main`: `git checkout -b feature/<short-name>`
2. Implement the feature with tests
3. Add an entry at the top of `frontend/src/lib/changelog.ts` (the public **What's new** page, `/whats-new`): date it shipped, `kind` (`new` / `improved` / `fixed`), a short user-facing title and description, and an optional in-app `link`
4. Commit and push the branch
Never implement features directly on `main`.

### Bug fixes
Bug fixes can be committed directly to the current branch (or a `fix/` branch if on `main`).

## Architecture

This is a monorepo with a Bun workspace (`package.json` at root) containing `backend/` and `frontend/`.

### Backend (`backend/src/`)
- **Runtime**: Hono. Runs on Bun locally/Docker (`src/index.ts`) and on Vercel's Node.js runtime in production (`api/index.ts` → `src/app.ts`). Runtime code must stay **Node-compatible**: no `Bun.*` APIs or `bun:*` imports outside tests, and relative imports use explicit `.js` extensions (the packages are `"type": "module"`).
- **Database**: libSQL via `@libsql/client` (`src/db/client.ts`). `TURSO_DATABASE_URL` (+ `TURSO_AUTH_TOKEN`) selects Turso in production; otherwise `DB_PATH` (or the repo-root `pastebin.db`) is used as a local `file:` DB. All queries are **async**: `await db.query<Row, Args>(sql).get/all/run(...)`. Use `await db.transaction(async () => { ... })` for multi-statement writes — queries awaited inside the callback run on the transaction automatically (AsyncLocalStorage).
- **App vs server**: `src/app.ts` builds the Hono app (no side effects, no migrations). `src/index.ts` is the Bun server; `api/index.ts` (repo root) is the Vercel function.
- **Auth**: JWT stored as httpOnly cookie **and** returned in response body as `token`. All API clients send it as `Authorization: Bearer <token>`. Both `requireAuth` and `optionalAuth` middlewares accept either cookie or Bearer header.
- **Migrations**: `src/db/migrations/*.sql`, tracked in `_migrations`. Run by `bun run migrate` — which `bun run dev`, `bun run start` (Docker) and the Vercel build command all call first. They do **not** run at request time.
- **OG images**: `@resvg/resvg-js` with fonts bundled in `backend/assets/fonts/` (`loadSystemFonts: false`) — serverless hosts have no system fonts. `vercel.json` ships them via `includeFiles`.
- **Search**: SQLite FTS5 virtual table (`documents_fts`) with Porter stemmer, kept in sync via triggers
- **Syntax highlighting**: `shiki` runs server-side at paste creation time, result stored as `highlighted_html`
- **Rate limiting**: In-memory via `rate_limit_log` table — no external cache needed

### Frontend (`frontend/src/`)
- **State**: TanStack Query for all server state. Auth state lives in the `["me"]` query key.
- **Auth flow**: Token stored in `localStorage` as `auth_token`. `useAuth` hook skips the `/me` fetch entirely if no token exists (`enabled: !!getToken()`). On 401, token is cleared from localStorage. Logout clears token locally first (never fails).
- **Layout**: `AppShell` renders either `TopNav` layout (logged-out) or `Sidebar` layout (logged-in) based on auth state. Shows a full-page spinner while auth is loading to prevent layout flash.
- **API layer**: All requests go through `apiFetch` in `api/client.ts` which attaches the Bearer token and `ngrok-skip-browser-warning` header automatically.
- **Routing**: `ProtectedRoute` wraps auth-required pages. `/` redirects to `/new` when logged in via `HomeRedirect` component.
- **Reserved handles**: profiles live at `/:handle`, so `backend/src/lib/reservedHandles.ts` blocks handles that would shadow a top-level route. Add new top-level routes there too.
- **Mux panel** (`/mux`, `pages/mux/MuxPage.tsx`): tmux-style split panes of pastes. The layout is a binary split tree (`lib/muxTree.ts`, pure + unit-tested with `bun test`) stored per user in `localStorage` (`clippr-mux:<userId>`); `computeLayout` flattens it to absolute rects so panes never remount when splitting/closing (editors keep drafts). Panes have a minimum size (`MIN_PANE_W`/`MIN_PANE_H` in `muxTree.ts`): split buttons disable and divider drags clamp (`canSplit`, `ratioBounds`) rather than going below it. Editors (see `can_edit`) change **content only** in a pane; saves send `PATCH /api/documents/:slug` with `expected_updated_at`, which returns **409** if the paste changed elsewhere (pane shows Reload / Overwrite).
- **Live refresh + "who's editing"**: open views poll `GET /api/documents/:slug/latest?since=<updated_at>` every 5 s (`hooks/useLiveDoc.ts`) instead of refetching `GET /:slug`, which counts a view. It returns the paste only if it changed, plus `editors`, the people whose heartbeat (`POST /:slug/editing`, every 10 s from `hooks/useEditingHeartbeat.ts`; `DELETE` on close) is under 20 s old, not counting the caller. Stored in `document_editors`, because serverless instances share no memory. DocPage and non-editing Mux panes apply the new version to the `["doc", slug]` cache; editors don't (it would reset the draft) and rely on `expected_updated_at` → 409, which the edit page now sends too. `updated_at` is the paste's version: every write sets it to `MAX(unixepoch(), updated_at + 1)` so two saves in one second still differ.
- **Diagram pastes**: `language = "diagram"`, `content` = an Excalidraw scene as JSON (`backend/src/lib/diagram.ts` validates it: ≤1 MB, no embedded images). Shiki is skipped (`highlighted_html` is null). Search indexes the `search_text` column, not `content` (label text for diagrams, content for code), so JSON never matches or shows in excerpts; **every write to `documents` must set `search_text`**. `preview_svg` is a browser-made snapshot used only by the OG image (sanitized, never returned by the API). A paste can't switch between diagram and code. The MCP tool `draw_diagram` builds scenes from a nodes/edges spec with `backend/src/lib/diagramBuild.ts` (layered auto-layout, full Excalidraw 0.18 elements with bound labels and arrows); `read_paste` summarises a diagram's labels unless `raw: true`. Frontend: Excalidraw is only imported by `components/diagram/DiagramCanvas.tsx`, loaded with `React.lazy` (keep it out of the main bundle); its fonts are copied to `public/excalidraw/` by `frontend/scripts/copy-excalidraw-assets.mjs` (run by `dev`/`build`) so nothing loads from a CDN.

- **Checklist pastes**: `language = "checklist"`, `content` = Markdown task lines (`- [ ] item` / `- [x] item`), validated and normalised by `backend/src/lib/checklist.ts` (1–500 items, ≤500 chars each); `search_text` holds the item text only, Shiki is skipped. Items are ticked **without editing** via `POST /api/documents/:slug/check` `{ index, checked, text }`, which changes just that item and returns **409** if the item at `index` no longer has that `text`. Who may tick is `canCheckDoc` (`lib/docAccess.ts`), the same people as `canEditDoc`; GET returns it as `can_check`. MCP tools `check_items` / `add_checklist_items` go through `changeChecklist` (`lib/documentWrites.ts`), which re-applies the change to the latest version (compare-and-swap on `updated_at`) instead of returning 409; items are found by 1-based number or text (`findChecklistItem`). A paste's kind (code / diagram / checklist) can't change after creation. Frontend: `lib/checklist.ts`, `components/checklist/` (`ChecklistEditor` for new/edit/Mux edit, `ChecklistView` for ticking).

- **Paste editor layout** (New + Edit): `components/document/DocEditor.tsx` is the card (large title, then the settings row: language / who can see it / group / collection as compact selects, then the editor). On phones (`useIsMobile`, 768px) the settings fold into one summary button (`settingsSummary` in `lib/pasteSettings.ts`) that opens `components/ui/BottomSheet.tsx`. The kind of a new paste is picked with `EditorKindTabs` in the sticky header (`StickyEditorHeader`'s `lead` slot; the title is then screen-reader only on desktop). Pasting into the code editor picks the language with `detectLanguage` when `shouldDetectLanguage` says so (the editor was empty, or it's still Plain Text) and shows a "detected" tag until the user picks one. `/new` shows `JumpBackIn` and `RecentPastes` under the card. Layers: phone nav 200 < bottom sheet 250 < `Modal` 300.

- **Markdown pastes**: `language = "markdown"`, `content` = plain Markdown. It's its own editor mode (icon in the top-right of new/edit, `EditorMode = "markdown"`), not an entry in the code language picker (`SUPPORTED_LANGUAGES`); an old saved default language of `markdown` opens `/new` in that mode. The backend treats it like code (Shiki still runs; the viewer ignores it). Frontend: `lib/markdown.ts`, `components/markdown/` (`MarkdownEditor` with Write / Preview tabs, `MarkdownView` = marked + DOMPurify, also used by `DocViewer`).

- **Collections**: folders of pastes. A paste is in at most one collection (`documents.collection_id`, `ON DELETE SET NULL`). `collections.group_id` NULL = personal (only `owner_id` sees it); otherwise a group collection that every group member sees (`owner_id` = creator). Rules live in `backend/src/lib/collections.ts`: any member may create a group collection; rename/delete = creator or group owner/admin (`canManageCollection`); only a paste's owner files it, and a group collection only takes that group's `group` pastes (`canFileInCollection`). Filing is `PUT /api/documents/:slug/collection` (doesn't bump `updated_at`); `POST /api/documents` takes `collection_id`; a PATCH that moves a paste out of the group unfiles it. Frontend: `/collections`, `/collections/:id`, `components/collection/` (`CollectionSelect` in the new-paste editor, `MoveToCollectionModal` on DocPage), and a Collections section on `GroupPage`.

- **Colour themes**: `lib/themes.ts` lists the palettes (id, name, dark/light `mode`, picker swatch). `<html>` carries `data-theme="<id>"` (palette) and `data-mode="dark|light"` (its base); `main.tsx` sets both before first render from `localStorage["clippr-theme"]`. In `index.css`, `:root` is Dark, `:root[data-mode="light"]` is the light base, and each other palette overrides colour tokens in `:root[data-theme="<id>"]`. `--color-blue` is the **accent** in every palette (not necessarily blue) — use it (or `--gradient-brand`) instead of hard-coded hex. Code that only cares about light vs dark (Shiki stripping, Excalidraw, CodeEditor, export) reads `mode` from `useTheme()`. The picker is `components/layout/ThemePicker.tsx`. A palette marked `hidden: true` in `THEMES` (currently Forest, Plum, Rose, Peach) keeps its CSS but is left out of the picker (`PICKER_THEMES`); `resolveTheme` turns a saved hidden id into Dark or Light by its mode.

- **API tokens**: `clp_…` bearer tokens (`backend/src/lib/apiTokens.ts`, table `api_tokens`, only the SHA-256 hash is stored). `requireAuth`/`optionalAuth` accept them alongside JWTs via `authenticate()` (`middleware/auth.ts`), which also sets `c.var.authVia` (`"session"` | `"token"`). Personal tokens are managed at `/api/tokens`, which needs a **session** (a token can't mint or revoke tokens); `kind = 'oauth'` rows are OAuth access tokens (1 h, `expires_at`).

- **MCP server / memory vault**: `POST /api/mcp` (`backend/src/mcp/server.ts`) is a hand-written, **stateless** MCP server (Streamable HTTP, plain JSON replies, no sessions/SSE; GET → 405) that only accepts API tokens. Tools live in `mcp/tools.ts` and must reuse the REST rules: document writes go through `lib/documentWrites.ts` (`createDocument`/`updateDocument`, shared with `routes/documents.ts`), search through `lib/searchDocs.ts` (shared with `GET /api/search`, which also takes `collection_id` and `mine`). Group tools (`list_groups`, `list_group_pastes`) only reach groups the caller is a member of (`resolveGroup` in `mcp/tools.ts`, by slug, id or name) and only `privacy = 'group'` pastes. The server's `INSTRUCTIONS` tell Claude when to save memory. The vault (`lib/memory.ts`): `memory_vault` maps a user to their personal `memory` collection and private "Memory Index" paste (`ensureVault` creates/reuses them); notes are private `markdown` pastes with topic/tags/summary in `memory_entries`; `rebuildIndex` rewrites the index after every save/update (topics nest on `/`). Topics match by `topicKey` (case, `-`, `_`, `.`, spaces ignored): `memory_index({ topic })` lists one topic via `matchTopics` (from the root, else any run of segments), and without a topic returns the full index up to `FULL_INDEX_MAX` (30) notes, else `renderOverview` (topics + counts); saves respell topics with `canonicalTopic` so `projects/email` lands in an existing `projects/e-mail`. The index paste itself always lists everything. **Group memory**: each group can have a shared vault (`group_memory_vault`, created by `ensureGroupVault` on first use by any member): a group collection named `memory` plus a group "Memory Index" paste; notes are `group` pastes in it, so every member reads them and any member's `update_memory` works on them (`updateMemory` finds the vault from the note's collection). `Vault.groupId` is null for personal vaults; `listMemories` lists a group vault's notes by any author and the index shows `@author`. MCP: `memory_index`/`save_memory` take `group` (resolved with `resolveGroup`, members only); the personal `memory_index` ends with the group vaults the user can read. **Inbox** (`lib/inbox.ts`): a personal collection named `inbox` (reused case-insensitively, created on first use) for handing things between devices/sessions; `send_to_inbox` files a private paste there, `read_inbox` lists items oldest first with content, `inbox_done` unfiles them (no `updated_at` bump). **Decision logs** (`lib/decisions.ts`, table `decision_logs`): `record_decision` adds a `## YYYY-MM-DD — title` entry (decision, why, context, options) to one Markdown paste per project, newest first, creating it on first use; projects match by `topicKey`. Personal logs are private pastes; with `group` it's a group paste every member can read and add to (unique per group + project). Entries are inserted into the latest version (retries on 409), so hand edits survive. `list_decisions` lists logs or a project's latest entries. Paste links in tool output use `FRONTEND_URL` (`lib/siteUrl.ts`). Frontend: `components/settings/ConnectClaudeCard.tsx` on the Settings page.

- **OAuth (for claude.ai connectors)**: `backend/src/routes/oauth.ts`. Discovery at `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server` (`vercel.json` rewrites `/.well-known/*` to the function; `app.ts` mounts them at the root). Dynamic client registration (`/api/oauth/register`, public clients, https or loopback redirect URIs), `GET /api/oauth/authorize` (PKCE S256 required) redirects to the frontend consent page `/oauth/authorize` (`pages/oauth/OAuthConsentPage.tsx`), which posts to `/api/oauth/approve` (session only) for a one-time code; `/api/oauth/token` does `authorization_code` and `refresh_token` (rotated; the grant keeps its `api_tokens` row so revoking it in Settings disconnects the client). The OAuth issuer is `FRONTEND_URL` (or the request origin locally). MCP/OAuth endpoints use an `origin: *` CORS policy (bearer-only), everything else the app's (`middleware/cors.ts`). `ProtectedRoute` keeps the query string in `?next=` so the consent page survives login.

- **Version history**: `lib/revisions.ts`, table `document_revisions` (title + content snapshot keyed by `version` = the paste's `updated_at`). **Every write that changes title/content must call `ensureBaseline(doc)` before and `recordRevision(doc.id, userId)` after** (done in `createDocument`, `updateDocument`, `changeChecklist` and `POST /:slug/check`). Saves by the same person within `FOLD_WINDOW_S` (5 min) fold into one revision (never the first one); restores pass `{ separateRevision: true }` so they can be undone; only `MAX_REVISIONS` (50) per paste are kept. Diffs are line diffs from `lib/diff.ts` (Myers, no deps; gives up as `truncated` past ~1000 changed lines); diagrams are compared by label text. REST: `GET /:slug/revisions`, `GET /:slug/revisions/:version[?against=]`, `POST /:slug/revisions/:version/restore` (editors, `expected_updated_at` → 409). MCP: `paste_history`, `diff_paste` (`since`/`days`/`from`/`to`), `restore_paste_version`. Frontend: History button on DocPage → `components/document/HistoryModal.tsx`.

- **Comments**: `lib/comments.ts`, tables `document_comments` (one level of threads: a reply's `parent_id` is always a top-level comment; there is no resolving) and `comment_notifications` (owner → `comment`, everyone who has written in the thread and can still view → `reply`, @mentioned users who can view → `mention`; the writer is skipped unless Claude posted it for them (`via = 'claude'`), so users hear when their Claude replies; the bell says "Claude replied" and links to `#comment-<id>`; shown in the bell via `/api/sends/notifications` and counted in `unread-count`). Anyone signed in who can view a paste may comment; authors edit their own; authors and `canEditDoc` users delete. `@claude` (a reserved handle) sets `mentions_claude`: MCP `list_comments({ for_claude: true })` lists open requests on pastes the user can edit (their own + their groups' group pastes); Claude does the work and replies with `add_comment` (`via = 'claude'`); a request is answered once a `via = 'claude'` comment follows it in its thread (`isAnswered`; `resolved_at` is a legacy column: threads resolved before resolving was removed still count as answered). GET returns `answered` for each comment. REST: `GET/POST /api/documents/:slug/comments`, `PATCH/DELETE /api/comments/:id`, `PATCH /api/comments/notifications/:id/read`. Frontend: `components/document/CommentsPanel.tsx` under the paste on DocPage (links `#comment-<id>`); comments longer than 3 lines show a clamped preview that expands on click. Requests reach the user's own Claude without polling or an API key: `pendingRequestsNote` (`lib/comments.ts`) appends open requests to the MCP `initialize` instructions and the personal `memory_index`: requests the user wrote themselves are handled straight away (reply), requests written by others are only offered, so a teammate's text can't steer the user's Claude. The comment box says so when the text mentions @claude (`frontend/src/lib/claudeRequest.ts`): the commenter's Claude replies next session if they can edit the paste; otherwise the owner sees it.

### Android app (`mobile/`)
- Capacitor shell whose `server.url` is the deployed site (`capacitor.config.ts`, override with `CLIPPR_URL`), so it needs no CORS or API-URL changes and picks up web deploys automatically. Not a Bun workspace: it uses npm (`mobile/package-lock.json`).
- `.github/workflows/android.yml` builds the APK on pushes touching `mobile/` (or manually) and uploads it as an artifact. Release signing is optional via `ANDROID_KEYSTORE_*` secrets; see `mobile/README.md`.
- `MainActivity.java` maps the Android back button to WebView history.
- **`assets/clippr-shell.js`** is injected by `MainActivity` into every page of the site (document start, plus after each load). It makes the app work with any deployed frontend: saves `blob:`/`data:` `<a download>` clicks through `ClipprFiles`, routes `navigator.clipboard.writeText` to `ClipprClipboard`, adds app-like touch CSS (no tap highlight, no selection/callouts on buttons and nav), reports the page colours at the screen's top and bottom to `ClipprShell` (`ShellPlugin.java`), which paints the status/navigation bar areas to match (its own drawables in the DecorView overlay, sized to the DecorView padding; never replace the window background: the splash resets it, and replacing it resets the padding and makes the page jump), sends logged-out visits to `/` to `/login` (no marketing page in the app), hides the splash screen (`@capacitor/splash-screen`, 10 s fallback) once `.app-main`/`.topnav-layout` has rendered, and adds pull-to-refresh (a reload; skipped inside canvases, editors, inputs, dialogs and scrolled panels). Zoom and overscroll stretch are disabled (the stretch made the fixed bottom nav jump). Splash images come from `npm run icons` (`scripts/make-splash.mjs`).
- **File downloads**: the WebView ignores `<a download>`, so web code must save files with `saveBlob` (`frontend/src/lib/saveFile.ts`). In the app it sends the file (base64) to the native `ClipprFiles` plugin (`FileSaverPlugin.java`, via `Capacitor.nativePromise`); in a browser it's a normal download.
- **Clipboard**: use `copyText` (`frontend/src/lib/clipboard.ts`), never `navigator.clipboard` directly: in the app it goes to the native `ClipprClipboard` plugin (`ClipboardPlugin.java`), and it rejects on failure so callers can show an error. Both helpers find plugins with `nativePlugin` (`lib/nativeBridge.ts`).
- **Links**: other sites open in the phone's browser (Capacitor's `launchIntent`). `MainActivity` also catches `target="_blank"` / `window.open` (e.g. diagram element links) via `onCreateWindow`.

- **Focus list** (`backend/src/lib/focus.ts`, `/api/focus`): the pastes a user is busy with right now, shown on **My Pastes** (your own `/:handle` renders `pages/user/MyPastes.tsx`: tabs Focus (default) / All / Pinned / Team activity in `?view=`, one row list with 5 importance bars from `heatLevel`, unpinned zero-bar pastes under "Fading out"; All pages `GET /api/documents?sort=updated&q=`). `/focus` redirects there. `recordActivity(user, doc, 'view'|'edit'|'comment')` writes `document_activity`; it's called from `GET /api/documents/:slug` (signed in; **not** with `?count_view=0`, `/latest` or MCP `read_paste`); Mux panes load with `count_view=0` and send `POST /:slug/seen` on the first click/scroll/focus in the pane (at most every 30 min, `seenDue`), `createDocument`/`updateDocument`/`changeChecklist`, `POST /:slug/check` and `addComment`, so **new write paths should call it too**. Repeats within 30 min bump the last row instead of adding one; rows past 30 days are pruned. `getFocus` scores at read time (no jobs): own view 1, edit/comment 3, a teammate's edit/comment on a paste the user is involved in (touched, pinned or owns; only after they first touched it) 2, a mention/reply notification 4, each halved every 3 days (`HALF_LIFE_S`) and ignored after 21. Pins (`document_pins`, `expires_at` NULL = forever; the client computes "end of today" locally) come first. Results go through `viewableSql` (`lib/docAccess.ts`, shared with `/api/saved`), so lost access drops a paste. Teammates' *views* are never exposed. MCP: `list_focus`. Frontend: `components/focus/` (`JumpBackIn`, a row of links under the `/new` editor, `PinButton` on DocPage and, `compact`, on each row), `lib/focus.ts`.

- **Sending vs sharing** (`backend/src/lib/sharing.ts`, used by `POST /api/sends`, `POST /api/documents/:slug/shares` and the MCP `share_paste`): public/group pastes are *sent* (`document_sends`, a notification + optional message; group pastes only to members); private pastes are *shared* (`document_shares`, grants view access, owner only, no notification). MCP `list_received` merges both, hiding pastes the user can no longer view.

- **Library** (`backend/src/lib/library.ts`, `/api/library`; page `/library`, `pages/library/LibraryPage.tsx`): Shared with me and Saved in one list, one row per paste, merged from `document_sends` (to the user), `document_shares` (with the user) and `saved_pastes`, filtered by `viewableSql`. Tabs in `?view=` (`all`/`unread`/`shared`/`saved`); `q` matches title, owner or sender handle; `counts` ignore `q`. A paste is unread while any send of it to the user is unread; **opening it marks those read** (`markSendsRead` in `GET /api/documents/:slug`, not with `?count_view=0`, and in `POST /:slug/seen`). `POST /api/library/read-all` reads sends only (the bell's other notifications stay). `GET /api/library/unread` feeds the Library nav badge. `/shared` and `/saved` redirect to the matching tab. The old `/api/sends/inbox` and `/api/saved` list endpoints remain (Mux's picker uses `/api/saved`).

### Key data model notes
- Documents have three privacy levels: `public`, `group` (group members only), `private` (owner + explicitly shared users)
- **Who may edit**: `canEditDoc` (`backend/src/lib/docAccess.ts`): the owner, plus group members on `group` pastes. GET returns it as `can_edit`, and the frontend gates Edit buttons on it. Members change title/content only: a PATCH from a non-owner that changes `privacy`/`group_id` gets 403 (resending the current values is fine). Delete and filing into collections stay owner-only.
- Groups have `public`/`private` visibility. Members have roles: `owner`, `admin`, `member`
- Invite flow: `GET /api/groups/join/:code` previews, `POST` joins. Frontend auto-joins on page load if user is already authenticated.

### Mobile
All UI work must be mobile-friendly. Breakpoint is `768px`. On mobile:
- The sidebar is hidden; a fixed bottom nav (`MobileNav` from `Sidebar.tsx`) is shown instead
- `app-main` gets reduced padding and extra bottom padding (84px) for the nav bar
- New components should use `flexWrap`, avoid fixed widths, and test at 375px width

### Deployment
- **Vercel (everything)**: one project with the **repo root** as its root directory. Root `vercel.json` installs with Bun, runs migrations, builds `frontend/` into `frontend/dist`, and rewrites `/api/*` to the single function `api/index.ts`. Bot user-agents on `/docs/:slug` and `/join/:code` are rewritten to the function. **Vercel passes the function the original URL, not the rewrite destination**, so `src/app.ts` has `/docs/:slug` and `/join/:code` routes that forward to the OG meta handlers.
- **Env vars (Vercel)**: `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `JWT_SECRET`, `FRONTEND_URL` (production URL — used for OG meta links and CORS), `NODE_ENV=production`. Leave `VITE_API_URL` **unset** so the frontend calls same-origin `/api`.
- **Database**: Turso (libSQL). FTS5 + triggers work unchanged. Databases `clippr` (prod) and `clippr-preview` live in AWS `ap-south-1` (Mumbai); `vercel.json` pins functions to `bom1` (Mumbai) to keep query latency low — change both together if you move regions. Turso rejects connection PRAGMAs (`journal_mode`, `synchronous`, `busy_timeout`) in migrations; only `foreign_keys` is allowed (guarded by a test).
- **Preview deployments**: migrations run during *every* Vercel build. Scope the production `TURSO_*` vars to the **Production** environment only and give **Preview** its own Turso database, so a branch's migration never touches production data before merge.
- **Self-hosted alternative**: Docker — `docker-compose.yml` at repo root, SQLite file in named volume `db_data` (`DB_PATH=/data/pastebin.db`).

### First-time Turso setup (fresh database, no data to import)
1. `turso db create pastepad`, then `turso db tokens create pastepad`.
2. Set the env vars above on Vercel and deploy. The build runs `bun run migrate`, which creates the schema on the empty database.
3. Verify in `turso db shell pastepad`: `SELECT name FROM _migrations;` lists 001–012, and **`PRAGMA foreign_keys;` returns 1**. The schema relies on `ON DELETE CASCADE`, so if it returns 0, fix FK enforcement before going live.
4. Smoke test: signup/login, create a paste, search, OG image, group join.
