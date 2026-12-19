import { marked, type Token } from "marked";
import { languageLabel } from "./pasteSettings";

/** A paste link standing alone as a top-level paragraph of a Markdown text. */
export interface Embed {
  slug: string;
  /** Where the link's text starts and ends in the Markdown. */
  from: number;
  to: number;
}

/** A run of Markdown to render as it is, or one paste to show as a card. */
export type Segment = { md: string } | { embed: string };

const PASTE_PATH = /^\/docs\/([A-Za-z0-9_-]{1,64})\/?$/;

/** At most this many links in one text show as cards; the rest stay links. */
export const MAX_EMBEDS = 30;

/**
 * The slug a line links to when the whole line is a link to a paste on this site
 * (`origin`), bare or in `<…>`, absolute or starting with `/docs/`; otherwise null.
 */
export function embedSlug(line: string, origin: string): string | null {
  const text = line.trim().replace(/^<(.*)>$/, "$1");
  if (!/^(https?:\/\/|\/docs\/)/.test(text) || /\s/.test(text)) return null;
  let url: URL;
  try {
    url = new URL(text, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin || url.search || url.hash) return null;
  return url.pathname.match(PASTE_PATH)?.[1] ?? null;
}

/**
 * The paste links in a Markdown text that show as embeds: each alone in a top-level paragraph,
 * the first `MAX_EMBEDS` of them.
 */
export function findEmbeds(md: string, origin: string, tokens: Token[] = marked.lexer(md)): Embed[] {
  const embeds: Embed[] = [];
  let at = 0;
  for (const t of tokens) {
    if (embeds.length >= MAX_EMBEDS) break;
    const start = md.indexOf(t.raw, at);
    if (start < 0) continue;
    at = start + t.raw.length;
    if (t.type !== "paragraph") continue;
    const slug = embedSlug(t.raw, origin);
    if (!slug) continue;
    const lead = t.raw.length - t.raw.trimStart().length;
    embeds.push({ slug, from: start + lead, to: start + t.raw.trimEnd().length });
  }
  return embeds;
}

/** The slug a block shows as a card: the block is one paste link alone in a paragraph; else null. */
export function blockEmbedSlug(raw: string, origin: string): string | null {
  const [e] = findEmbeds(raw, origin);
  return e && raw.slice(e.from, e.to) === raw.trim() ? e.slug : null;
}

/**
 * The Markdown split around its embeds. Each Markdown run gets the text's link reference
 * definitions too, so `[text][ref]` still works in a run that doesn't hold its definition.
 */
export function embedSegments(md: string, origin: string): Segment[] {
  const tokens = marked.lexer(md);
  const embeds = findEmbeds(md, origin, tokens);
  if (!embeds.length) return [{ md }];
  const defs = tokens
    .filter((t) => t.type === "def")
    .map((t) => t.raw.trim())
    .join("\n");
  const withDefs = (text: string) => (defs ? `${text}\n\n${defs}` : text);
  const out: Segment[] = [];
  let at = 0;
  for (const e of embeds) {
    const text = md.slice(at, e.from);
    if (text.trim()) out.push({ md: withDefs(text) });
    out.push({ embed: e.slug });
    at = e.to;
  }
  const rest = md.slice(at);
  if (rest.trim()) out.push({ md: withDefs(rest) });
  return out;
}

/**
 * Replaces the selection `from`–`to` of `doc` with `url` on a paragraph of its own: blank
 * lines are added around it where the text beside it has none. `anchor` is just after it.
 */
export function insertEmbed(doc: string, from: number, to: number, url: string) {
  const before = doc.slice(0, from);
  const after = doc.slice(to);
  const lead = before === "" || before.endsWith("\n\n") ? "" : before.endsWith("\n") ? "\n" : "\n\n";
  const tail = after === "" || after.startsWith("\n\n") ? "" : after.startsWith("\n") ? "\n" : "\n\n";
  const insert = lead + url + tail;
  return { from, to, insert, anchor: from + lead.length + url.length };
}

/** The link to a paste on this site. */
export const pasteUrl = (slug: string, origin: string) => `${origin}/docs/${slug}`;

/** "Markdown", "Checklist", "Sheet", "Diagram", or the code language's label. */
export function embedKindLabel(language: string): string {
  const kinds: Record<string, string> = { markdown: "Markdown", checklist: "Checklist", sheet: "Sheet", diagram: "Diagram" };
  return kinds[language] ?? languageLabel(language);
}
