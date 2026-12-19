# Markdown pastes embed other pastes with a plain link on its own line

**Status:** Proposed · **Date:** 2026-12-20

## Context
People want to show one paste inside another: a deploy script, a checklist or a diagram inside a
Markdown write-up, kept up to date as the inner paste changes. Every paste has its own privacy
(public, group, private plus shares), and pastes are read by the viewer, search, history,
Word/PDF export, OG images and the MCP tools.

## Decision
- Only Markdown pastes hold embeds; any kind of paste can be embedded.
- An embed is a link to a paste on this site (`<origin>/docs/<slug>`, `/docs/<slug>` or in
  `<…>`) standing alone as a top-level paragraph. Links in sentences, lists, quotes or code stay
  links (`findEmbeds` in `frontend/src/lib/pasteEmbeds.ts`, built on `marked.lexer`).
- The browser loads each embedded paste with the viewer's own access
  (`GET /api/documents/:slug?count_view=0`, so no view is counted) and shows it read-only with an
  Open link. The one exception is ticking a checklist: people who may tick it (`can_check`) can
  tick it in the embed, through the same `POST /:slug/check`; never in the editor. A 401/403/404 shows the same locked box with no title, so a private, deleted or
  missing paste can't be told apart.
- One level only: embeds inside an embedded paste stay links.
- Word/PDF export, search, OG images and MCP `read_paste` see the link as it is written.

## Alternatives considered
| Option | Why not |
|---|---|
| A custom tag (`::paste[slug]`) | Shows as raw text everywhere that doesn't know it (export, MCP, other Markdown tools); a link still works there. |
| Embedding grants access to the inner paste | Would let anyone who can see the outer paste read a private one, bypassing its own sharing. |
| Rendering embeds on the server | Needs the viewer's access per paste at render time and a new endpoint; the existing GET already applies it. |
| Nesting embeds several levels | Needs loop detection and makes one page load a chain of requests; one level covers the use. |
| Child pages or multi-file pastes | Different features with their own data model; may come later. |

## Consequences
- No backend or schema change; exports and MCP need no change.
- A page makes one request per embedded paste, and shows at most 30 embeds (`MAX_EMBEDS`); later
  paste links stay links.
- Embeds load when they appear (they are always refetched then) and on window focus, but are not
  on the page's 5 s live poll: a change made elsewhere while the outer paste is open shows on the
  next load. Ticking an embedded checklist that changed meanwhile gets the usual 409 and reloads it.
- In the editor (Block mode and the Preview tab) embedded checklists can't be ticked.
- Embedded checklists can be ticked by the people who may tick them; everything else (sheet cells, diagrams, code, Markdown) is edited on the paste's own page.
- A link only embeds on the site it points to: links to another deployment stay links.
