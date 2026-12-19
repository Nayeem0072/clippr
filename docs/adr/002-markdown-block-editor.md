# Markdown Block mode edits the same Markdown, with a block editor built in the app

**Status:** Proposed · **Date:** 2026-12-19

## Context
Markdown pastes are edited as Markdown source (CodeMirror, Write / Preview tabs). People also want
a Notion-style way to edit: the page as rendered blocks they click into, a `/` menu to make a
block a heading, list, quote or code, and blocks they can drag around. Pastes are read and written
by the REST API, search (`search_text`), history diffs, Word/PDF export, OG images and the MCP
tools, all of which expect Markdown.

## Decision
- Block mode is a second editor over the same `content`: plain Markdown. Normal / Block is a
  per-browser choice (`localStorage["clippr-md-mode"]`), not stored on the paste, and can be
  switched at any time.
- The editor is built in the app (`components/markdown/BlockEditor.tsx`), with no new
  dependency. Blocks are the top-level tokens from `marked.lexer`, one per list item
  (`lib/markdownBlocks.ts`). A block shows rendered until clicked, then edits as Markdown in a
  textarea.
- The text is only rewritten once the user edits a block, so opening a paste in Block mode never
  changes it.

## Alternatives considered
| Option | Why not |
|---|---|
| A block JSON format (new paste kind or flag) | Every reader of `content` (search, history, export, OG, MCP) would need a second format, plus a migration path between them. |
| BlockNote or TipTap (WYSIWYG) | A large dependency for the editor bundle; their Markdown round trip drops what they don't model (tables, raw HTML, some list layouts), which would rewrite people's pastes. |

## Consequences
- No backend, search, export or MCP change; pastes written in either mode look the same.
- Inline formatting (bold, links) is Markdown syntax while a block is being edited, not WYSIWYG.
- An edit changes only the edited block: blocks still next to their original neighbour keep the
  text between them. New or moved blocks get a blank line (a line break inside a list), and a
  numbered list whose order changed is renumbered from its smallest number.
- Revisit with a WYSIWYG library if people want inline formatting without Markdown syntax.
