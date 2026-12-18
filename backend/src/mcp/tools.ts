import { db } from "../db/client.js";
import { canEditDoc, canViewDoc } from "../lib/docAccess.js";
import {
  canViewCollection,
  getCollection,
  listCollectionDocs,
  listVisibleCollections,
  type VisibleCollection,
} from "../lib/collections.js";
import { changeChecklist, changeSheet, createDocument, updateDocument, withTabRows, type ChecklistChange, type SheetChange } from "../lib/documentWrites.js";
import {
  SHEET_LANGUAGE, SHEET_MAX_COLS, SHEET_MAX_ROWS, applyCellChanges, checkSheet, findTab, isSheet, normalizeRows, parseRef,
  parseSheet, renderWorkbook, workbookOf, type CellChange, type SheetTab, type Workbook,
} from "../lib/sheet.js";
import { checklistProgress, findChecklistItem, isChecklist, parseChecklist, renderChecklist } from "../lib/checklist.js";
import { searchDocs } from "../lib/searchDocs.js";
import { ensureInbox, listInbox, markInboxDone } from "../lib/inbox.js";
import { sendDoc, shareDoc } from "../lib/sharing.js";
import { diffVersions, getRevision, listRevisions, previousRevision, revisionAt } from "../lib/revisions.js";
import { formatUnified } from "../lib/diff.js";
import { addComment, claudeRequests, isAnswered, pendingRequestsNote, listComments, type CommentView } from "../lib/comments.js";
import { getDecisionLog, listDecisionLogs, recordDecision, splitEntries } from "../lib/decisions.js";
import { buildDiagramScene, DIAGRAM_COLORS, DIAGRAM_SHAPES, parseDiagramSpec } from "../lib/diagramBuild.js";
import { DIAGRAM_LANGUAGE, diagramText, isDiagram } from "../lib/diagram.js";
import {
  ensureGroupVault,
  ensureVault,
  listGroupVaults,
  listMemories,
  matchTopics,
  renderIndex,
  renderOverview,
  saveMemory,
  topicsOf,
  UNCATEGORIZED,
  updateMemory,
  VAULT_COLLECTION_NAME,
  type TopicAdjusted,
} from "../lib/memory.js";
import { getFocus, type FocusItem } from "../lib/focus.js";
import { MAX_PLANNER_TASKS, MAX_PLANNER_TEXT, addTask, isDay, pastDays, setDone, tasksOn, todayError, type PlannerTask } from "../lib/planner.js";
import { pasteUrl, siteUrl } from "../lib/siteUrl.js";
import type { AuthUser, Collection, Document } from "../types/index.js";

/**
 * The tools clippr exposes to Claude over MCP. Each one runs as the token's user and goes
 * through the same access rules as the REST API (lib/documentWrites.ts, lib/docAccess.ts, …).
 */

export type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };
type Args = Record<string, unknown>;

export type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: Record<string, boolean>;
  run: (user: AuthUser, args: Args) => Promise<ToolResult>;
};

export class ToolError extends Error {}

const text = (t: string): ToolResult => ({ content: [{ type: "text", text: t }] });
const fail = (t: string): never => { throw new ToolError(t); };
const date = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";

/** "3h ago", "2d ago": for focus reasons. */
function ago(ts: number, now = Math.floor(Date.now() / 1000)): string {
  const s = Math.max(0, now - ts);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

/** One line of list_focus: the paste, then why it's there. */
function focusLine(f: FocusItem): string {
  const why: string[] = [];
  if (f.pin) why.push(f.pin.expires_at ? `pinned until ${date(f.pin.expires_at)}` : "pinned");
  if (f.reasons.views_7d) why.push(`opened ${f.reasons.views_7d}× this week`);
  const lo = f.reasons.last_other;
  if (lo) why.push(`@${lo.handle} ${lo.kind === "edit" ? "edited" : "commented"} ${ago(lo.at)}`);
  if (f.reasons.new_comments) why.push(`${f.reasons.new_comments} new comment${f.reasons.new_comments === 1 ? "" : "s"}`);
  if (f.reasons.updated_since_seen) why.push("changed since you last looked");
  return `- ${f.title} — slug ${f.slug} · @${f.owner_handle} · ${f.language}${why.length ? " · " + why.join(" · ") : ""}`;
}

function str(args: Args, key: string, opts: { required?: boolean } = {}): string | undefined {
  const v = args[key];
  if (v === undefined || v === null) return opts.required ? fail(`${key} is required`) : undefined;
  if (typeof v !== "string") return fail(`${key} must be a string`);
  if (opts.required && !v.trim()) fail(`${key} is required`);
  return v;
}

function num(args: Args, key: string): number | undefined {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n)) return fail(`${key} must be a number`);
  return n;
}

/** Accept a bare slug or a full paste URL (…/docs/<slug>). */
function slugOf(args: Args): string {
  const raw = str(args, "slug", { required: true })!.trim();
  const m = raw.match(/\/docs\/([A-Za-z0-9_-]+)/);
  const slug = m ? m[1] : raw;
  if (!/^[A-Za-z0-9_-]+$/.test(slug)) fail("slug is not a valid paste slug or URL");
  return slug;
}

/** Find a collection the user can see, by id or (case-insensitive) name. "memory" = the vault. */
async function resolveCollection(user: AuthUser, ref: unknown): Promise<Collection> {
  if (typeof ref === "number" || (typeof ref === "string" && /^\d+$/.test(ref.trim()))) {
    const col = await getCollection(Number(ref));
    if (!col || !(await canViewCollection(col, user.id))) fail(`Collection ${ref} not found`);
    return col!;
  }
  if (typeof ref !== "string" || !ref.trim()) return fail("collection must be a name or id");
  const name = ref.trim();
  if (name.toLowerCase() === VAULT_COLLECTION_NAME) return (await ensureVault(user)).collection;
  const matches = (await listVisibleCollections(user.id)).filter((c) => c.name.toLowerCase() === name.toLowerCase());
  if (matches.length === 0) return fail(`No collection named "${name}". Use list_collections to see them.`);
  if (matches.length > 1) {
    return fail(
      `Several collections are named "${name}": ${matches.map((c) => `${c.id}${c.group_name ? ` (group ${c.group_name})` : " (personal)"}`).join(", ")}. Pass the id instead.`
    );
  }
  return (await getCollection(matches[0].id))!;
}

async function loadDoc(slug: string): Promise<Document> {
  const doc = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(slug);
  return doc ?? fail(`Paste ${slug} not found`);
}

/** One of the user's groups, by slug, id or (case-insensitive) name. Only groups they're a member of. */
async function resolveGroup(user: AuthUser, ref: unknown): Promise<MyGroup> {
  if (ref === undefined || ref === null || (typeof ref === "string" && !ref.trim())) return fail("group is required");
  if (typeof ref !== "string" && typeof ref !== "number") return fail("group must be a slug, name or id");
  const want = String(ref).trim();
  const groups = await myGroups(user);
  const exact = groups.filter((g) => g.slug === want || String(g.id) === want);
  if (exact.length === 1) return exact[0];
  const named = groups.filter((g) => g.name.toLowerCase() === want.toLowerCase() || g.slug.toLowerCase() === want.toLowerCase());
  if (named.length === 1) return named[0];
  if (named.length > 1) return fail(`Several of your groups are named "${want}": ${named.map((g) => g.slug).join(", ")}. Pass the slug instead.`);
  return fail(`You're not in a group called "${want}". Use list_groups to see your groups.`);
}

type MyGroup = { id: number; slug: string; name: string; description: string | null; visibility: string; role: string };

function myGroups(user: AuthUser) {
  return db
    .query<MyGroup, [number]>(
      `SELECT g.id, g.slug, g.name, g.description, g.visibility, gm.role
       FROM groups g JOIN group_members gm ON gm.group_id = g.id
       WHERE gm.user_id = ? ORDER BY g.name COLLATE NOCASE`
    )
    .all(user.id);
}

function collectionLabel(c: VisibleCollection) {
  return `${c.name} (id ${c.id}, ${c.group_name ? `group: ${c.group_name}` : "personal"}, ${c.doc_count} paste${c.doc_count === 1 ? "" : "s"})`;
}

const TAGS_SCHEMA = { type: "array", items: { type: "string" }, description: "Short keywords, e.g. [\"auth\", \"bugfix\"]." };
const TOPIC_SCHEMA = {
  type: "string",
  description: "Folder-like topic for the index. Use / to nest, e.g. \"projects/clippr\" or \"learning/rust\". Reuse topics already in the index.",
};

const DATE_SCHEMA = {
  type: "string",
  description: "The user's local date today, as YYYY-MM-DD.",
};

/** The `date` argument (the user's local today), checked like the REST API. */
function plannerDate(args: Args): string {
  const day = str(args, "date", { required: true })!.trim();
  const err = todayError(day);
  return err ? fail(err) : day;
}

/** The `items` argument: 1 to MAX_PLANNER_ITEMS entries. */
function plannerItems(args: Args): unknown[] {
  const raw = args.items;
  if (!Array.isArray(raw) || raw.length === 0) fail("items must be a non-empty array");
  if ((raw as unknown[]).length > MAX_PLANNER_ITEMS) fail(`At most ${MAX_PLANNER_ITEMS} items per call`);
  return raw as unknown[];
}

const MAX_PLANNER_ITEMS = 50;

/** Today's planner as a numbered task list. */
function renderPlanner(day: string, tasks: PlannerTask[]): string {
  if (tasks.length === 0) return `Daily Planner for ${day}: nothing planned yet.`;
  const done = tasks.filter((t) => t.done).length;
  const lines = tasks.map((t, i) => `${i + 1}. [${t.done ? "x" : " "}] ${t.text}${t.first_day < day ? ` (from ${t.first_day})` : ""}`);
  return `Daily Planner for ${day} (${done} of ${tasks.length} done):\n${lines.join("\n")}`;
}

/** One task of a past day: done that day, carried over, or dropped later (with its note). */
function pastLine(t: PlannerTask, i: number): string {
  const state = t.done ? "done" : t.dropped_day ? `dropped ${t.dropped_day}${t.drop_note ? `: ${t.drop_note}` : ""}` : "carried over";
  return `${i + 1}. [${t.done ? "x" : " "}] ${t.text} (${state})`;
}

/** Above this many notes, memory_index without a topic returns an overview instead of the whole index. */
export const FULL_INDEX_MAX = 30;

const adjustedNote = (a: TopicAdjusted | undefined) =>
  a ? `Filed under the existing topic "${a.to}" (you sent "${a.from}").\n` : "";

export const TOOLS: Tool[] = [
  {
    name: "memory_index",
    title: "Read memory index",
    description:
      "Read the directory of your memory vault: saved memory notes grouped by topic, with links, dates, summaries and tags. Call it first when starting a substantive task. " +
      `A small vault (up to ${FULL_INDEX_MAX} notes) comes back in full; a larger one comes back as an overview of topics with note counts. ` +
      "Then call it with `topic` (e.g. the project you're working on, \"projects/clippr\" or just \"clippr\") to list that topic's notes, and read_paste the ones that matter. " +
      "Topic matching ignores case, \"-\", \"_\" and spaces. " +
      "Pass `group` to read a group's shared memory instead (team conventions, decisions and context any member's Claude saved); the personal index lists the group vaults you can read.",
    inputSchema: {
      type: "object",
      properties: {
        topic: { type: "string", description: "Only list notes under this topic (and its sub-topics), e.g. \"projects/clippr\" or \"clippr\"." },
        group: { type: ["string", "number"], description: "Group slug, name or id: read that group's shared memory." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(user, args) {
      const group = args.group !== undefined && args.group !== null && args.group !== "" ? await resolveGroup(user, args.group) : null;
      const vault = group ? await ensureGroupVault(user, group.id) : await ensureVault(user);
      const header =
        (group ? `Shared memory of group ${group.name} (${group.slug}). Notes are visible to every member.\n` : "") +
        `Memory collection: "${vault.collection.name}" (id ${vault.collection.id}) — ${siteUrl()}/collections/${vault.collection.id}\n` +
        `Index paste: ${pasteUrl(vault.indexDoc.slug)}\n\n`;
      // Point at shared vaults from the personal index, so Claude knows they exist.
      let footer = "";
      if (!group) {
        const requests = await pendingRequestsNote(user);
        if (requests) footer += `\n\n${requests}`;
        const shared = await listGroupVaults(user);
        if (shared.length) {
          footer += `\n\nGroup memory you can read (memory_index with group): ${shared.map((g) => `${g.name} (${g.slug}, ${g.notes} note${g.notes === 1 ? "" : "s"})`).join(", ")}.`;
        }
      }
      const query = str(args, "topic")?.trim();
      const showAuthor = !!group;

      const items = await listMemories(user, vault);
      if (!query) {
        return text(header + (items.length <= FULL_INDEX_MAX ? vault.indexDoc.content : renderOverview(items)) + footer);
      }

      const uncategorized = query.toLowerCase() === UNCATEGORIZED.toLowerCase();
      const topics = uncategorized ? [] : matchTopics(query, topicsOf(items));
      const notes = uncategorized ? items.filter((i) => !i.topic) : items.filter((i) => i.topic && topics.includes(i.topic));
      if (notes.length === 0) {
        return text(`${header}No topic matches "${query}".\n\n${renderOverview(items)}${footer}`);
      }
      // Several unrelated topics (e.g. "email" in projects/ and work/): name the roots that matched.
      const roots = topics.filter((t) => !topics.some((o) => o !== t && t.toLowerCase().startsWith(`${o.toLowerCase()}/`)));
      const intro = roots.length > 1 ? `"${query}" matches several topics: ${roots.join(", ")}.\n\n` : "";
      const title = uncategorized ? UNCATEGORIZED : roots.length === 1 ? `Memory: ${roots[0]}` : `Memory: ${query}`;
      return text(header + intro + renderIndex(notes, undefined, { title, showAuthor }) + footer);
    },
  },
  {
    name: "save_memory",
    title: "Save a memory note",
    description:
      "Save a new Markdown note to the user's private memory vault (the \"memory\" collection in clippr), or with `group` to that group's shared vault, and add it to the memory index. Use after meaningful work: what was done, decisions and why, key file paths/commands, open questions and next steps. Write it so a future session can pick up from it. Never include secrets (passwords, API keys, tokens). If a note on the same subject already exists, use update_memory instead.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short, specific title, e.g. \"clippr: MCP memory vault design\"." },
        content: { type: "string", description: "The note, in Markdown." },
        topic: TOPIC_SCHEMA,
        tags: TAGS_SCHEMA,
        summary: { type: "string", description: "One line (≤300 chars) shown in the index." },
        group: {
          type: ["string", "number"],
          description: "Save to this group's shared memory (slug, name or id) instead of your private vault. Only for knowledge the whole team should have; never personal details.",
        },
      },
      required: ["title", "content", "topic"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    async run(user, args) {
      const group = args.group !== undefined && args.group !== null && args.group !== "" ? await resolveGroup(user, args.group) : null;
      const r = await saveMemory(user, args, { groupId: group?.id ?? null });
      if (!r.ok) fail(r.error);
      const { doc, topicAdjusted } = r as Extract<typeof r, { ok: true }>;
      const where = group ? ` to ${group.name}'s shared memory` : "";
      return text(
        `Saved memory "${doc.title}"${where} (slug ${doc.slug}): ${pasteUrl(doc.slug)}\n${adjustedNote(topicAdjusted)}The memory index was updated.`
      );
    },
  },
  {
    name: "update_memory",
    title: "Update a memory note",
    description:
      "Update an existing note in the memory vault: replace its content, or append to it (e.g. a dated \"## Update 2026-12-02\" section), and/or change its title, topic, tags or summary. The index is rebuilt afterwards.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "The note's slug or URL." },
        content: { type: "string", description: "New full Markdown content (replaces the note)." },
        append: { type: "string", description: "Markdown to add at the end of the note. Don't combine with content." },
        title: { type: "string" },
        topic: TOPIC_SCHEMA,
        tags: TAGS_SCHEMA,
        summary: { type: "string" },
      },
      required: ["slug"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    async run(user, args) {
      const r = await updateMemory(user, slugOf(args), args);
      if (!r.ok) fail(r.error);
      const { doc, topicAdjusted } = r as Extract<typeof r, { ok: true }>;
      return text(`Updated memory "${doc.title}": ${pasteUrl(doc.slug)}${topicAdjusted ? `\n${adjustedNote(topicAdjusted).trim()}` : ""}`);
    },
  },
  {
    name: "search",
    title: "Search pastes",
    description:
      "Full-text search across every clippr paste the user can see (their own, their groups', shared with them, and public ones). Narrow it with collection (name or id; \"memory\" = the memory vault), mine, or language. Returns slugs, titles and excerpts; use read_paste for the full text.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Words to look for (prefix-matched, stemmed)." },
        collection: { type: ["string", "number"], description: "Collection name or id to search in." },
        mine: { type: "boolean", description: "Only the user's own pastes." },
        language: { type: "string", description: "e.g. markdown, typescript, checklist, diagram, sheet." },
        limit: { type: "number", description: "1–50, default 10." },
        page: { type: "number", description: "Page number, default 1." },
      },
      required: ["query"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(user, args) {
      const q = str(args, "query", { required: true })!.trim();
      if (q.length < 2) fail("query must be at least 2 characters");
      const collection = args.collection !== undefined && args.collection !== null ? await resolveCollection(user, args.collection) : null;
      const r = await searchDocs({
        q,
        userId: user.id,
        collectionId: collection?.id,
        mine: args.mine === true,
        lang: str(args, "language"),
        limit: num(args, "limit") ?? 10,
        page: num(args, "page") ?? 1,
      });
      if (r.results.length === 0) return text(`No pastes match "${q}"${collection ? ` in "${collection.name}"` : ""}.`);
      const lines = r.results.map((d, i) => {
        const excerpt = (d.excerpt ?? "").replace(/<\/?mark>/g, "**").replace(/\s+/g, " ").trim();
        return `${(r.page - 1) * r.limit + i + 1}. ${d.title} — slug ${d.slug} · ${d.language} · ${d.privacy} · by @${d.owner_handle} · updated ${date(d.updated_at)}\n   ${pasteUrl(d.slug)}\n   ${excerpt}`;
      });
      return text(`${r.total} result${r.total === 1 ? "" : "s"}${r.has_more ? ` (showing page ${r.page})` : ""}:\n\n${lines.join("\n\n")}`);
    },
  },
  {
    name: "read_paste",
    title: "Read a paste",
    description: "Read a paste's full content and details by slug or URL (any paste the user can see).",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Paste slug or URL." },
        raw: { type: "boolean", description: "Diagrams and sheets only: return the stored JSON instead of a summary (diagram labels) or table (sheet values)." },
      },
      required: ["slug"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(user, args) {
      const doc = await loadDoc(slugOf(args));
      if (!(await canViewDoc(doc, user.id))) fail(`Paste ${doc.slug} not found`);
      const owner = await db.query<{ handle: string }, [number]>("SELECT handle FROM users WHERE id = ?").get(doc.owner_id);
      const col = doc.collection_id ? await getCollection(doc.collection_id) : null;
      const colName = col && (await canViewCollection(col, user.id)) ? `${col.name} (id ${col.id})` : "none";
      const header = [
        `Title: ${doc.title}`,
        `Slug: ${doc.slug} · ${pasteUrl(doc.slug)}`,
        `Language: ${doc.language} · Privacy: ${doc.privacy} · Owner: @${owner?.handle ?? "?"}`,
        `Collection: ${colName}`,
        `Updated: ${date(doc.updated_at)} (updated_at=${doc.updated_at}) · Can edit: ${(await canEditDoc(doc, user.id)) ? "yes" : "no"}`,
        ...(isChecklist(doc.language) ? [`Checklist: ${checklistProgress(parseChecklist(doc.content) ?? [])} (tick items with check_items)`] : []),
      ].join("\n");
      if (isSheet(doc.language) && args.raw !== true) {
        const sheet = parseSheet(doc.content);
        if (sheet) return text(`${header}\n\n---\n\n${sheetSummary(sheet)}`);
      }
      if (isDiagram(doc.language) && args.raw !== true) {
        let elements: unknown[] = [];
        try { elements = JSON.parse(doc.content)?.elements ?? []; } catch { /* stored diagrams are validated JSON */ }
        const live = Array.isArray(elements) ? elements.filter((e: any) => e && !e.isDeleted) : [];
        const labels = diagramText(live);
        return text(
          `${header}\n\n---\n\nExcalidraw diagram with ${live.length} element${live.length === 1 ? "" : "s"} (pass raw: true for the JSON). Its text:\n\n${labels || "(no text)"}`
        );
      }
      return text(`${header}\n\n---\n\n${doc.content}`);
    },
  },
  {
    name: "list_collections",
    title: "List collections",
    description: "List every collection (folder of pastes) the user can see: personal ones and their groups'.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    async run(user) {
      const cols = await listVisibleCollections(user.id);
      if (cols.length === 0) return text("No collections yet.");
      return text(cols.map((c) => `- ${collectionLabel(c)}`).join("\n"));
    },
  },
  {
    name: "list_collection",
    title: "List a collection's pastes",
    description: "List the pastes in one collection (by name or id; \"memory\" = the memory vault), most recently updated first.",
    inputSchema: {
      type: "object",
      properties: {
        collection: { type: ["string", "number"], description: "Collection name or id." },
        limit: { type: "number", description: "Max pastes to list, default 50." },
      },
      required: ["collection"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(user, args) {
      const col = await resolveCollection(user, args.collection);
      const limit = Math.max(1, Math.min(num(args, "limit") ?? 50, 200));
      const docs = await listCollectionDocs(col.id, user.id);
      if (docs.length === 0) return text(`"${col.name}" (id ${col.id}) is empty.`);
      const lines = docs
        .slice(0, limit)
        .map((d) => `- ${d.title} — slug ${d.slug} · ${d.language} · ${d.privacy} · by @${d.owner_handle} · updated ${date(d.updated_at)}`);
      const more = docs.length > limit ? `\n…and ${docs.length - limit} more.` : "";
      return text(`"${col.name}" (id ${col.id}), ${docs.length} paste${docs.length === 1 ? "" : "s"}:\n${lines.join("\n")}${more}`);
    },
  },
  {
    name: "list_recent_pastes",
    title: "List my recent pastes",
    description: "List the user's own most recently updated pastes.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "number", description: "1–100, default 20." } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(user, args) {
      const limit = Math.max(1, Math.min(num(args, "limit") ?? 20, 100));
      const docs = await db
        .query<{ slug: string; title: string; language: string; privacy: string; updated_at: number }, [number, number]>(
          "SELECT slug, title, language, privacy, updated_at FROM documents WHERE owner_id = ? ORDER BY updated_at DESC, id DESC LIMIT ?"
        )
        .all(user.id, limit);
      if (docs.length === 0) return text("No pastes yet.");
      return text(docs.map((d) => `- ${d.title} — slug ${d.slug} · ${d.language} · ${d.privacy} · updated ${date(d.updated_at)}`).join("\n"));
    },
  },
  {
    name: "list_focus",
    title: "List what I'm focused on",
    description:
      "The pastes the user is busy with right now, most important first: ones they pinned, then ones they (and teammates on shared pastes) opened, edited or commented on lately, where recent activity counts more and old activity fades after a few days. Each line says why it's there (opened 5× this week, @someone edited 2h ago, new comments). Use it for \"what was I working on?\", \"what needs my attention?\" or to find the paste the user means by \"that thing from yesterday\".",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "number", description: "1–50, default 10." } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(user, args) {
      const limit = Math.max(1, Math.min(num(args, "limit") ?? 10, 50));
      const items = await getFocus(user.id, limit);
      if (items.length === 0) return text("Nothing in focus yet: the list fills up as the user opens, edits and comments on pastes, or pins them.");
      return text(items.map(focusLine).join("\n"));
    },
  },
  {
    name: "planner_today",
    title: "Read today's Daily Planner",
    description:
      "The user's Daily Planner for today: their own to-do list for the day (not a paste). Tasks they didn't finish on earlier days carry over and say which day they're from. " +
      "Use it for \"what's on my plate today?\" or before adding or ticking tasks.",
    inputSchema: { type: "object", properties: { date: DATE_SCHEMA }, required: ["date"], additionalProperties: false },
    annotations: { readOnlyHint: true },
    async run(user, args) {
      const day = plannerDate(args);
      return text(renderPlanner(day, await tasksOn(user.id, day)));
    },
  },
  {
    name: "planner_add",
    title: "Add to the Daily Planner",
    description:
      "Add tasks to the end of the user's Daily Planner for today, e.g. when they say \"add X to my planner\" or \"remind me today to…\". Returns today's list.",
    inputSchema: {
      type: "object",
      properties: {
        items: { type: "array", items: { type: "string" }, description: "The new tasks' text, one per task." },
        date: DATE_SCHEMA,
      },
      required: ["items", "date"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    async run(user, args) {
      const day = plannerDate(args);
      const items = plannerItems(args).map((t) => (typeof t === "string" ? t.replace(/\s+/g, " ").trim() : fail("items must be strings")));
      if (items.some((t) => !t || t.length > MAX_PLANNER_TEXT)) fail(`Each task must be 1–${MAX_PLANNER_TEXT} characters`);
      const room = MAX_PLANNER_TASKS - (await tasksOn(user.id, day)).length;
      if (items.length > room) fail(`Today's list holds ${MAX_PLANNER_TASKS} tasks; there is room for ${Math.max(room, 0)} more. Nothing was added.`);
      let added = 0;
      for (const t of items) {
        if (!(await addTask(user.id, day, t))) fail(`Today's list is full: added ${added} of ${items.length}.`);
        added++;
      }
      return text(`Added ${items.length} task${items.length === 1 ? "" : "s"}.\n\n${renderPlanner(day, await tasksOn(user.id, day))}`);
    },
  },
  {
    name: "planner_check",
    title: "Tick Daily Planner tasks",
    description:
      "Tick (or untick) tasks on the user's Daily Planner for today, e.g. after finishing one. Name tasks by their number in planner_today (1 = first) or by their text; a unique part of the text is enough. Returns today's list.",
    inputSchema: {
      type: "object",
      properties: {
        items: { type: "array", items: { type: ["string", "number"] }, description: "Tasks to change: numbers (1-based) and/or text." },
        checked: { type: "boolean", description: "true ticks (default), false unticks." },
        date: DATE_SCHEMA,
      },
      required: ["items", "date"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    async run(user, args) {
      const day = plannerDate(args);
      const refs = plannerItems(args);
      if (args.checked !== undefined && typeof args.checked !== "boolean") fail("checked must be true or false");
      const checked = args.checked !== false;
      const tasks = await tasksOn(user.id, day);
      const list = tasks.map((t) => ({ checked: t.done, text: t.text }));
      const hits = refs.map((ref) => {
        const hit = findChecklistItem(list, ref);
        return hit.ok ? tasks[hit.index] : fail(hit.error);
      });
      for (const t of new Set(hits)) await setDone(t.id, day, checked);
      return text(`${checked ? "Ticked" : "Unticked"} ${new Set(hits).size}.\n\n${renderPlanner(day, await tasksOn(user.id, day))}`);
    },
  },
  {
    name: "planner_past",
    title: "Read past Daily Planner days",
    description:
      "The user's earlier days in the Daily Planner. Without day: the latest days that had tasks, each with how many were done. With day (YYYY-MM-DD, before today): that day's tasks as the day ended. Use it for \"what did I get done yesterday?\" or \"what did I plan on Monday?\".",
    inputSchema: {
      type: "object",
      properties: {
        day: { type: "string", description: "A day before today, YYYY-MM-DD." },
        limit: { type: "number", description: "Without day: how many days, 1–60, default 7." },
        date: DATE_SCHEMA,
      },
      required: ["date"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(user, args) {
      const today = plannerDate(args);
      const day = str(args, "day")?.trim();
      if (day) {
        if (!isDay(day) || day >= today) fail("day must be a date before today, as YYYY-MM-DD");
        const tasks = await tasksOn(user.id, day);
        if (tasks.length === 0) return text(`No tasks on ${day}.`);
        return text(`${day}:\n${tasks.map(pastLine).join("\n")}`);
      }
      const limit = Math.max(1, Math.min(Math.floor(num(args, "limit") ?? 7), 60));
      const { items, meta } = await pastDays(user.id, today, { page: 1, limit, offset: 0 });
      if (items.length === 0) return text("No earlier days yet.");
      const more = meta.has_more ? `\n…and ${meta.total - items.length} earlier day${meta.total - items.length === 1 ? "" : "s"}; raise limit to see them.` : "";
      return text(`Earlier days, newest first:\n${items.map((d) => `- ${d.day}: ${d.done} of ${d.total} done`).join("\n")}${more}`);
    },
  },
  {
    name: "publish_paste",
    title: "Publish a paste",
    description:
      "Create a new paste in clippr and return its link. Public by default — only do this when the user asks to publish or share something. Use privacy \"private\" for a private paste or \"group\" (with group) to share with a group. Markdown by default; pass a language (e.g. typescript, python, json) for code, or \"checklist\" for a to-do list (one \"- [ ] item\" line per item). For a spreadsheet use write_sheet.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        content: { type: "string" },
        language: { type: "string", description: "Default \"markdown\". Code languages get syntax highlighting." },
        privacy: { type: "string", enum: ["public", "private", "group"], description: "Default \"public\"." },
        group: { type: ["string", "number"], description: "Group slug, name or id (one you're in), required when privacy is \"group\"." },
        collection: { type: ["string", "number"], description: "Optional collection (name or id) to file it in." },
      },
      required: ["title", "content"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    async run(user, args) {
      const privacy = str(args, "privacy") ?? "public";
      let groupId: number | null = null;
      if (privacy === "group") {
        const g = args.group;
        if (g === undefined || g === null || g === "") fail("group is required when privacy is \"group\"");
        groupId = (await resolveGroup(user, g)).id;
      }
      const collection = args.collection !== undefined && args.collection !== null ? await resolveCollection(user, args.collection) : null;
      const r = await createDocument(user, {
        title: str(args, "title", { required: true })!.trim(),
        content: str(args, "content", { required: true }),
        language: str(args, "language") || "markdown",
        privacy,
        group_id: groupId,
        collection_id: collection?.id ?? null,
      });
      if (!r.ok) fail(r.error);
      const { doc } = r as Extract<typeof r, { ok: true }>;
      return text(`Published "${doc.title}" (${doc.privacy}): ${pasteUrl(doc.slug)}`);
    },
  },
  {
    name: "update_paste",
    title: "Edit a paste",
    description:
      "Change the title and/or content of a paste the user may edit (their own, or a group paste of a group they're in). Pass expected_updated_at from read_paste to avoid overwriting someone else's newer edit.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Paste slug or URL." },
        title: { type: "string" },
        content: { type: "string" },
        expected_updated_at: { type: "number", description: "The updated_at value read_paste showed." },
      },
      required: ["slug"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    async run(user, args) {
      const slug = slugOf(args);
      const doc = await loadDoc(slug);
      if (!(await canViewDoc(doc, user.id))) fail(`Paste ${slug} not found`);
      const title = str(args, "title");
      const content = str(args, "content");
      if (title === undefined && content === undefined) fail("Pass a title and/or content");
      const r = await updateDocument(user, slug, { title, content, expected_updated_at: num(args, "expected_updated_at") });
      if (!r.ok) {
        if (r.status === 409) fail("This paste was changed since you read it. Call read_paste again and re-apply your edit.");
        if (r.status === 403) fail("You can't edit this paste.");
        fail(r.error);
      }
      const { doc: updated } = r as Extract<typeof r, { ok: true }>;
      return text(`Updated "${updated.title}" (updated_at=${updated.updated_at}): ${pasteUrl(updated.slug)}`);
    },
  },
  {
    name: "check_items",
    title: "Tick checklist items",
    description:
      "Tick (or untick) items in a checklist paste without rewriting it, e.g. after finishing a task that's on the user's to-do list. " +
      "Name items by number (1 = first) or by their text; text matches ignoring case, and a unique part of the text is enough. " +
      "Works on the latest version, so other people's ticks aren't lost. Returns the updated list.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Checklist slug or URL." },
        items: {
          type: "array",
          items: { type: ["string", "number"] },
          description: "Items to change: numbers (1-based) and/or text, e.g. [2, \"rate-limit forwarding\"].",
        },
        checked: { type: "boolean", description: "true ticks (default), false unticks." },
      },
      required: ["slug", "items"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    async run(user, args) {
      const refs = args.items;
      if (!Array.isArray(refs) || refs.length === 0) fail("items must be a non-empty array");
      if (args.checked !== undefined && typeof args.checked !== "boolean") fail("checked must be true or false");
      const checked = args.checked !== false;
      let touched: number[] = [];
      const change: ChecklistChange = (items) => {
        touched = [];
        for (const ref of refs as unknown[]) {
          const hit = findChecklistItem(items, ref);
          if (!hit.ok) return hit;
          items[hit.index].checked = checked;
          touched.push(hit.index);
        }
        return { ok: true, items };
      };
      const r = await checklistWrite(user, slugOf(args), change);
      const names = [...new Set(touched)].map((n) => `${n + 1}. ${r.items[n].text}`);
      return text(
        `${checked ? "Ticked" : "Unticked"} ${names.length} item${names.length === 1 ? "" : "s"} in "${r.doc.title}" (${checklistProgress(r.items)}): ${pasteUrl(r.doc.slug)}\n` +
          `${names.map((n) => `- ${n}`).join("\n")}\n\n${renderChecklist(r.items)}`
      );
    },
  },
  {
    name: "add_checklist_items",
    title: "Add checklist items",
    description:
      "Add new unticked items to the end of a checklist paste, e.g. follow-up tasks that came up while working. Returns the updated list.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Checklist slug or URL." },
        items: { type: "array", items: { type: "string" }, description: "The new items' text, one per item." },
      },
      required: ["slug", "items"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    async run(user, args) {
      const raw = args.items;
      if (!Array.isArray(raw) || raw.length === 0) fail("items must be a non-empty array");
      const added = (raw as unknown[]).map((t) => (typeof t === "string" ? t.replace(/\s+/g, " ").trim() : fail("items must be strings")));
      if (added.some((t) => !t)) fail("Checklist items can't be empty");
      const r = await checklistWrite(user, slugOf(args), (items) => ({
        ok: true,
        items: [...items, ...added.map((t) => ({ checked: false, text: t }))],
      }));
      return text(
        `Added ${added.length} item${added.length === 1 ? "" : "s"} to "${r.doc.title}" (${checklistProgress(r.items)}): ${pasteUrl(r.doc.slug)}\n\n${renderChecklist(r.items)}`
      );
    },
  },
  {
    name: "write_sheet",
    title: "Write a sheet",
    description:
      "Create a sheet paste: a spreadsheet the user can edit in clippr like a small Google Sheet (a table of numbers, a budget, a comparison, a tracker). " +
      "Pass rows as lists of cells. A cell starting with \"=\" is a formula: cell refs like B2, ranges like B2:B9 inside functions, + - * / ^, & to join text, " +
      "and SUM AVERAGE MIN MAX COUNT ROUND ABS. For several tabs (like Excel sheets) pass sheets instead of rows; formulas only see their own tab. " +
      "Private by default. To replace every cell of an existing sheet (or add, rename, reorder or remove tabs), pass its slug with all its tabs; to change a few cells use set_cells, to add rows use append_rows.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        rows: {
          type: "array",
          items: { type: "array", items: { type: ["string", "number", "null"] } },
          description: "Rows of cells, top to bottom, e.g. [[\"Item\", \"Cost\"], [\"Rent\", 1200], [\"Total\", \"=SUM(B2:B2)\"]].",
        },
        header: { type: "boolean", description: "Show the first row as a header row (default true)." },
        sheets: {
          type: "array",
          description: `Instead of rows: the tabs, in order (at most 20). Names are unique, at most 40 characters, without "!".`,
          items: {
            type: "object",
            properties: {
              name: { type: "string" },
              rows: { type: "array", items: { type: "array", items: { type: ["string", "number", "null"] } } },
              header: { type: "boolean", description: "Default true." },
            },
            required: ["name", "rows"],
            additionalProperties: false,
          },
        },
        privacy: { type: "string", enum: ["private", "public", "group"], description: "New sheets only. Default \"private\"." },
        group: { type: ["string", "number"], description: "Group slug, name or id, when privacy is \"group\"." },
        collection: { type: ["string", "number"], description: "New sheets only: collection (name or id) to file it in." },
        slug: { type: "string", description: "Replace this existing sheet's cells instead of creating one." },
        expected_updated_at: { type: "number", description: "With slug: the updated_at you last saw, so someone else's edits aren't overwritten." },
      },
      required: ["title"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    async run(user, args) {
      const title = str(args, "title", { required: true })!.trim();
      const hasRows = args.rows !== undefined && args.rows !== null;
      const hasSheets = args.sheets !== undefined && args.sheets !== null;
      if (hasRows === hasSheets) fail("Pass either rows (one tab) or sheets (several tabs)");
      let wb: Workbook;
      if (hasRows) {
        const rows = normalizeRows(args.rows);
        if (!rows) fail("rows must be a list of rows, each a list of text or number cells");
        wb = workbookOf({ header: args.header !== false, rows: rows! });
      } else {
        if (!Array.isArray(args.sheets) || args.sheets.length === 0) fail("sheets must be a non-empty list of tabs");
        wb = {
          sheets: (args.sheets as any[]).map((t, i): SheetTab => {
            const rows = normalizeRows(t?.rows);
            if (!rows) return fail(`Tab ${i + 1}: rows must be a list of rows, each a list of text or number cells`);
            if (typeof t.name !== "string") fail(`Tab ${i + 1} needs a name`);
            return { name: t.name, header: t.header !== false, rows };
          }),
        };
      }
      const check = checkSheet(wb);
      if (!check.ok) return fail(check.error);
      const content = check.content;

      if (args.slug !== undefined && args.slug !== null && args.slug !== "") {
        const slug = slugOf(args);
        const doc = await loadDoc(slug);
        if (!(await canViewDoc(doc, user.id))) fail(`Paste ${slug} not found`);
        if (!isSheet(doc.language)) fail(`"${doc.title}" isn't a sheet (it's ${doc.language}).`);
        const r = await updateDocument(user, slug, { title, content, expected_updated_at: num(args, "expected_updated_at") });
        if (!r.ok) {
          if (r.status === 409) fail("This sheet was changed since you last saw it. Call read_paste again, or use set_cells to change just some cells.");
          if (r.status === 403) fail("You can't edit this sheet.");
          fail(r.error);
        }
        const { doc: updated } = r as Extract<typeof r, { ok: true }>;
        return text(`Rewrote "${updated.title}" (updated_at=${updated.updated_at}): ${pasteUrl(updated.slug)}\n\n${sheetSummary(parseSheet(updated.content)!)}`);
      }

      const privacy = str(args, "privacy") ?? "private";
      const groupId = privacy === "group" ? (await resolveGroup(user, args.group)).id : null;
      const collection = args.collection !== undefined && args.collection !== null ? await resolveCollection(user, args.collection) : null;
      const r = await createDocument(user, {
        title,
        content,
        language: SHEET_LANGUAGE,
        privacy,
        group_id: groupId,
        collection_id: collection?.id ?? null,
      });
      if (!r.ok) fail(r.error);
      const { doc } = r as Extract<typeof r, { ok: true }>;
      return text(`Created sheet "${doc.title}" (${doc.privacy}, updated_at=${doc.updated_at}): ${pasteUrl(doc.slug)}\n\n${sheetSummary(parseSheet(doc.content)!)}`);
    },
  },
  {
    name: "set_cells",
    title: "Set sheet cells",
    description:
      "Change some cells of a sheet paste without rewriting it. Name cells like a spreadsheet (A1 = top-left; read_paste shows the letters and numbers). " +
      "In a sheet with tabs, cells are in the first tab unless you pass sheet, or name the tab in the ref: Budget!B3 ('My tab'!B3 when the name has spaces). " +
      "A value starting with \"=\" is a formula; \"\" clears the cell. Cells past the edge grow the sheet. Works on the latest version, so other people's edits aren't lost. Returns the updated table.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Sheet slug or URL." },
        sheet: { type: ["string", "number"], description: "Tab name or 1-based number for refs that don't name one (default: the first tab)." },
        cells: {
          type: "array",
          items: {
            type: "object",
            properties: {
              ref: { type: "string", description: "Cell name, e.g. \"B3\" or \"Budget!B3\"." },
              value: { type: ["string", "number", "null"] },
            },
            required: ["ref", "value"],
            additionalProperties: false,
          },
        },
      },
      required: ["slug", "cells"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    async run(user, args) {
      const raw = args.cells;
      if (!Array.isArray(raw) || raw.length === 0) fail("cells must be a non-empty array");
      const changes: (CellChange & { tab: string | number | null })[] = (raw as any[]).map((c) => {
        const named = typeof c?.ref === "string" ? splitTabRef(c.ref) : null;
        const ref = named ? parseRef(named.cell) : null;
        if (!named || !ref) return fail(`"${c?.ref}" isn't a cell name like B3 or Budget!B3`);
        if (ref.row >= SHEET_MAX_ROWS || ref.col >= SHEET_MAX_COLS) fail(`${c.ref} is outside the sheet's limits (${SHEET_MAX_ROWS} rows, ${SHEET_MAX_COLS} columns)`);
        const v = c.value;
        if (v !== null && typeof v !== "string" && typeof v !== "number") fail("Each value must be text, a number or null");
        return { tab: named.tab, row: ref.row, col: ref.col, value: v === null ? "" : String(v) };
      });
      const r = await sheetWrite(user, slugOf(args), (wb) => {
        let next = wb;
        for (const ch of changes) {
          const t = tabIndex(next, ch.tab ?? tabArg(args));
          if (typeof t === "string") return { ok: false, status: 400, error: t };
          next = withTabRows(next, t, applyCellChanges(next.sheets[t].rows, [ch]));
        }
        return { ok: true, sheet: next };
      });
      return text(`Set ${changes.length} cell${changes.length === 1 ? "" : "s"} in "${r.doc.title}" (updated_at=${r.doc.updated_at}): ${pasteUrl(r.doc.slug)}\n\n${sheetSummary(r.sheet)}`);
    },
  },
  {
    name: "append_rows",
    title: "Add sheet rows",
    description: "Add rows to the end of a sheet paste (after its last non-empty row), e.g. new entries in a tracker or log. In a sheet with tabs, pass sheet to pick the tab (default: the first). Returns the updated table.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Sheet slug or URL." },
        sheet: { type: ["string", "number"], description: "Tab name or 1-based number (default: the first tab)." },
        rows: { type: "array", items: { type: "array", items: { type: ["string", "number", "null"] } } },
      },
      required: ["slug", "rows"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    async run(user, args) {
      if (!Array.isArray(args.rows) || args.rows.length === 0) fail("rows must be a non-empty list");
      const newRows: string[][] = (args.rows as unknown[]).map((row) =>
        Array.isArray(row)
          ? row.map((v) => (v === null || v === undefined ? "" : typeof v === "string" || typeof v === "number" ? String(v) : fail("Cells must be text, numbers or null")))
          : fail("rows must be lists of cells")
      );
      const r = await sheetWrite(user, slugOf(args), (wb) => {
        const t = tabIndex(wb, tabArg(args));
        if (typeof t === "string") return { ok: false, status: 400, error: t };
        const sheet = wb.sheets[t];
        const empty = sheet.rows.length === 1 && sheet.rows[0].every((v) => v === "");
        const start = empty ? 0 : sheet.rows.length;
        const changes = newRows.flatMap((row, i) => row.map((value, col) => ({ row: start + i, col, value })));
        return { ok: true, sheet: withTabRows(wb, t, applyCellChanges(sheet.rows, changes)) };
      });
      return text(`Added ${newRows.length} row${newRows.length === 1 ? "" : "s"} to "${r.doc.title}" (updated_at=${r.doc.updated_at}): ${pasteUrl(r.doc.slug)}\n\n${sheetSummary(r.sheet)}`);
    },
  },
  {
    name: "list_groups",
    title: "List my groups",
    description: "List the groups the user is a member of, with their role, member count, number of group pastes and when a group paste last changed.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    async run(user) {
      const groups = await db
        .query<MyGroup & { members: number; pastes: number; last_update: number | null }, [number]>(
          `SELECT g.id, g.slug, g.name, g.description, g.visibility, gm.role,
                  (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id) AS members,
                  (SELECT COUNT(*) FROM documents d WHERE d.group_id = g.id AND d.privacy = 'group') AS pastes,
                  (SELECT MAX(d.updated_at) FROM documents d WHERE d.group_id = g.id AND d.privacy = 'group') AS last_update
           FROM groups g JOIN group_members gm ON gm.group_id = g.id
           WHERE gm.user_id = ? ORDER BY g.name COLLATE NOCASE`
        )
        .all(user.id);
      if (groups.length === 0) return text("You're not in any groups.");
      return text(
        groups
          .map((g) => {
            const line = `- ${g.name} — slug ${g.slug} · ${g.visibility} · you: ${g.role} · ${g.members} member${g.members === 1 ? "" : "s"} · ${g.pastes} paste${g.pastes === 1 ? "" : "s"}${g.last_update ? ` · last change ${date(g.last_update)}` : ""}`;
            return g.description ? `${line}\n  ${g.description}` : line;
          })
          .join("\n")
      );
    },
  },
  {
    name: "list_group_pastes",
    title: "List a group's pastes",
    description:
      "List the pastes shared with one of the user's groups (by everyone in it), most recently changed first. Use days to see only recent activity, e.g. \"what's new in SIT this week\" → days: 7. Use read_paste for the content.",
    inputSchema: {
      type: "object",
      properties: {
        group: { type: ["string", "number"], description: "Group slug, name or id." },
        days: { type: "number", description: "Only pastes changed in the last N days." },
        limit: { type: "number", description: "1–100, default 30." },
      },
      required: ["group"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(user, args) {
      const group = await resolveGroup(user, args.group);
      const limit = Math.max(1, Math.min(num(args, "limit") ?? 30, 100));
      const days = num(args, "days");
      if (days !== undefined && days <= 0) fail("days must be more than 0");
      const since = days === undefined ? 0 : Math.floor(Date.now() / 1000 - days * 86400);
      const docs = await db
        .query<
          { slug: string; title: string; language: string; owner_handle: string; updated_at: number; collection: string | null },
          [number, number, number]
        >(
          `SELECT d.slug, d.title, d.language, u.handle AS owner_handle, d.updated_at, c.name AS collection
           FROM documents d
           JOIN users u ON u.id = d.owner_id
           LEFT JOIN collections c ON c.id = d.collection_id
           WHERE d.group_id = ? AND d.privacy = 'group' AND d.updated_at >= ?
           ORDER BY d.updated_at DESC, d.id DESC LIMIT ?`
        )
        .all(group.id, since, limit + 1);
      const window = days === undefined ? "" : ` changed in the last ${days} day${days === 1 ? "" : "s"}`;
      if (docs.length === 0) return text(`No pastes in ${group.name} (${group.slug})${window}.`);
      const lines = docs
        .slice(0, limit)
        .map((d) => `- ${d.title} — slug ${d.slug} · ${d.language} · by @${d.owner_handle} · updated ${date(d.updated_at)}${d.collection ? ` · in "${d.collection}"` : ""}`);
      const more = docs.length > limit ? `\n…and more; raise limit to see them.` : "";
      return text(`${group.name} (${group.slug}) pastes${window}:\n${lines.join("\n")}${more}`);
    },
  },
  {
    name: "draw_diagram",
    title: "Draw a diagram",
    description:
      "Draw a boxes-and-arrows diagram (architecture, flow, sequence of steps, org chart…) and save it as an editable Excalidraw diagram paste. " +
      "Describe nodes and edges; clippr lays them out (top-down or left-to-right) and the user can rearrange it in the editor. " +
      "Private by default. To redraw a diagram you made earlier in this conversation, pass its slug with the full new spec.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Paste title. Also drawn above the diagram unless show_title is false." },
        nodes: {
          type: "array",
          description: "The boxes, in a sensible reading order.",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "Short unique id used by edges, e.g. \"api\"." },
              label: { type: "string", description: "Text in the box (defaults to the id). Use \\n for a line break." },
              shape: { type: "string", enum: [...DIAGRAM_SHAPES], description: "Default rectangle. diamond for decisions, ellipse for start/end or external actors." },
              color: { type: "string", enum: Object.keys(DIAGRAM_COLORS), description: "Fill colour, default white. Use colour to group related nodes." },
            },
            required: ["id"],
            additionalProperties: false,
          },
        },
        edges: {
          type: "array",
          description: "Arrows between nodes.",
          items: {
            type: "object",
            properties: {
              from: { type: "string" },
              to: { type: "string" },
              label: { type: "string", description: "Short text on the arrow, e.g. \"HTTPS\" or \"yes\"." },
              dashed: { type: "boolean", description: "Dashed line, e.g. for async or optional flows." },
            },
            required: ["from", "to"],
            additionalProperties: false,
          },
        },
        direction: { type: "string", enum: ["down", "right"], description: "Flow direction, default down." },
        show_title: { type: "boolean", description: "Draw the title above the diagram (default true)." },
        privacy: { type: "string", enum: ["private", "public", "group"], description: "New diagrams only. Default \"private\"." },
        group: { type: ["string", "number"], description: "Group slug, name or id, when privacy is \"group\"." },
        collection: { type: ["string", "number"], description: "New diagrams only: collection (name or id) to file it in." },
        slug: { type: "string", description: "Redraw this existing diagram paste instead of creating one." },
        expected_updated_at: { type: "number", description: "With slug: the updated_at you last saw, so someone else's edits aren't overwritten." },
      },
      required: ["title", "nodes"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    async run(user, args) {
      const title = str(args, "title", { required: true })!.trim();
      const parsed = parseDiagramSpec({
        title: args.show_title === false ? undefined : title,
        direction: args.direction,
        nodes: args.nodes,
        edges: args.edges,
      });
      if (!parsed.ok) fail(parsed.error);
      const { spec } = parsed as Extract<typeof parsed, { ok: true }>;
      const scene = buildDiagramScene(spec);
      const summary = `${spec.nodes.length} node${spec.nodes.length === 1 ? "" : "s"}, ${spec.edges.length} edge${spec.edges.length === 1 ? "" : "s"}`;

      if (args.slug !== undefined && args.slug !== null && args.slug !== "") {
        const slug = slugOf(args);
        const doc = await loadDoc(slug);
        if (!(await canViewDoc(doc, user.id))) fail(`Paste ${slug} not found`);
        if (!isDiagram(doc.language)) fail(`"${doc.title}" isn't a diagram, so it can't be redrawn.`);
        const r = await updateDocument(user, slug, { title, content: scene, expected_updated_at: num(args, "expected_updated_at") });
        if (!r.ok) {
          if (r.status === 409) fail("This diagram was changed since you last saw it (maybe edited by hand). Ask the user before overwriting it, or create a new one.");
          if (r.status === 403) fail("You can't edit this diagram.");
          fail(r.error);
        }
        const { doc: updated } = r as Extract<typeof r, { ok: true }>;
        return text(`Redrew "${updated.title}" (${summary}, updated_at=${updated.updated_at}): ${pasteUrl(updated.slug)}`);
      }

      const privacy = str(args, "privacy") ?? "private";
      const groupId = privacy === "group" ? (await resolveGroup(user, args.group)).id : null;
      const collection = args.collection !== undefined && args.collection !== null ? await resolveCollection(user, args.collection) : null;
      const r = await createDocument(user, {
        title,
        content: scene,
        language: DIAGRAM_LANGUAGE,
        privacy,
        group_id: groupId,
        collection_id: collection?.id ?? null,
      });
      if (!r.ok) fail(r.error);
      const { doc } = r as Extract<typeof r, { ok: true }>;
      return text(`Drew "${doc.title}" (${summary}, ${doc.privacy}, updated_at=${doc.updated_at}): ${pasteUrl(doc.slug)}`);
    },
  },
  {
    name: "send_to_inbox",
    title: "Send to inbox",
    description:
      "Put something in the user's clippr inbox so they (or Claude in another session or on another device) can pick it up later, " +
      "e.g. \"save this for my laptop\", \"send this to Claude Code\". Saved as a private paste in the \"inbox\" collection.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Short title saying what it is." },
        content: { type: "string", description: "The text, code, links or instructions to hand over." },
        language: { type: "string", description: "Default \"markdown\"; a code language for code." },
      },
      required: ["title", "content"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    async run(user, args) {
      const inbox = await ensureInbox(user);
      const r = await createDocument(user, {
        title: str(args, "title", { required: true })!.trim(),
        content: str(args, "content", { required: true }),
        language: str(args, "language") || "markdown",
        privacy: "private",
        collection_id: inbox.id,
      });
      if (!r.ok) fail(r.error);
      const { doc } = r as Extract<typeof r, { ok: true }>;
      const count = (await listInbox(inbox, user)).length;
      return text(`Sent "${doc.title}" to the inbox (${count} item${count === 1 ? "" : "s"} waiting): ${pasteUrl(doc.slug)}`);
    },
  },
  {
    name: "read_inbox",
    title: "Read inbox",
    description:
      "Read what's waiting in the user's clippr inbox (things handed over from another device or session), oldest first, with each item's content. " +
      "Check it when the user says they sent you something or asks what's in their inbox. After acting on items, call inbox_done with their slugs.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Max items, 1–50, default 20." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(user, args) {
      const inbox = await ensureInbox(user);
      const limit = Math.max(1, Math.min(num(args, "limit") ?? 20, 50));
      const items = await listInbox(inbox, user);
      if (items.length === 0) return text("The inbox is empty.");
      const MAX = 4000;
      const shown = items.slice(0, limit).map((d, i) => {
        const body = isDiagram(d.language)
          ? `(a diagram; read_paste ${d.slug} to see it)`
          : isSheet(d.language)
            ? `(a sheet; read_paste ${d.slug} to see it)`
          : d.content.length > MAX
            ? `${d.content.slice(0, MAX)}\n…(truncated; read_paste ${d.slug} for the rest)`
            : d.content;
        return `## ${i + 1}. ${d.title}\nslug ${d.slug} · ${d.language} · sent ${date(d.created_at)} · ${pasteUrl(d.slug)}\n\n${body}`;
      });
      const more = items.length > limit ? `\n\n…and ${items.length - limit} more.` : "";
      return text(`${items.length} item${items.length === 1 ? "" : "s"} in the inbox:\n\n${shown.join("\n\n---\n\n")}${more}`);
    },
  },
  {
    name: "inbox_done",
    title: "Mark inbox items done",
    description: "Take items out of the inbox once they've been picked up or acted on. The pastes themselves are kept (just no longer in the inbox).",
    inputSchema: {
      type: "object",
      properties: {
        slugs: { type: "array", items: { type: "string" }, description: "Slugs or URLs of the inbox items." },
      },
      required: ["slugs"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    async run(user, args) {
      const raw = args.slugs;
      if (!Array.isArray(raw) || raw.length === 0) fail("slugs must be a non-empty array");
      const slugs = (raw as unknown[]).map((v) => slugOf({ slug: v }));
      const inbox = await ensureInbox(user);
      const { done, missing } = await markInboxDone(inbox, user, [...new Set(slugs)]);
      const left = (await listInbox(inbox, user)).length;
      const lines = [`Took ${done.length} item${done.length === 1 ? "" : "s"} out of the inbox; ${left} left.`];
      if (missing.length) lines.push(`Not in the inbox: ${missing.join(", ")}`);
      return text(lines.join("\n"));
    },
  },
  {
    name: "share_paste",
    title: "Share a paste with people",
    description:
      "Give a paste to one or more clippr users by handle (or email). Public and group pastes are sent: they get a notification and it shows in their \"Sent to me\" list, with your optional message. " +
      "Private pastes are shared instead: they get access to view it (only the paste's owner can do this; there's no notification or message). " +
      "Group pastes can only go to members of that group. Only do this when the user asks you to send or share something.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Paste slug or URL." },
        to: { type: "array", items: { type: "string" }, description: "Handles (with or without @) or emails." },
        message: { type: "string", description: "Short note shown with the notification (public and group pastes)." },
      },
      required: ["slug", "to"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    async run(user, args) {
      const doc = await loadDoc(slugOf(args));
      if (!(await canViewDoc(doc, user.id))) fail(`Paste ${doc.slug} not found`);
      const raw = args.to;
      const to = (Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : fail("to must be a list of handles or emails")) as unknown[];
      const people = [...new Set(to.map((t) => (typeof t === "string" ? t.trim() : "")).filter(Boolean))];
      if (people.length === 0) fail("to must name at least one person");
      if (people.length > 20) fail("Share with at most 20 people at a time");
      const message = str(args, "message")?.trim() || null;
      if (message && message.length > 500) fail("message must be at most 500 characters");

      const isPrivate = doc.privacy === "private";
      if (isPrivate && doc.owner_id !== user.id) fail("Only the owner can share a private paste.");
      const lines: string[] = [];
      for (const who of people) {
        const r = isPrivate ? await shareDoc(user, doc, who) : await sendDoc(user, doc, who, message);
        if (!r.ok) {
          const why =
            r.error === "User not found" ? "no clippr user with that handle or email"
            : r.error.startsWith("Cannot") ? "that's you"
            : r.error.startsWith("Recipient is not a member") ? "not a member of this paste's group"
            : r.error;
          lines.push(`- ${who}: not sent (${why})`);
          continue;
        }
        const name = `@${r.recipient.handle}`;
        lines.push(`- ${name}: ${isPrivate ? (r.already ? "already had access" : "can now view it") : r.already ? "already sent before" : "sent"}`);
      }
      const how = isPrivate ? "Shared private paste" : "Sent";
      const note = isPrivate && message ? "\n(Private pastes are shared without a notification, so the message wasn't delivered.)" : "";
      return text(`${how} "${doc.title}" (${pasteUrl(doc.slug)}):\n${lines.join("\n")}${note}`);
    },
  },
  {
    name: "list_received",
    title: "Pastes sent or shared with me",
    description:
      "List pastes other people sent to the user or shared with them, newest first, with who sent each and any message. Use days for recent ones only, e.g. \"what did people send me this week\" → days: 7.",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "number", description: "Only things received in the last N days." },
        from: { type: "string", description: "Only from this handle." },
        limit: { type: "number", description: "1–100, default 30." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(user, args) {
      const limit = Math.max(1, Math.min(num(args, "limit") ?? 30, 100));
      const days = num(args, "days");
      if (days !== undefined && days <= 0) fail("days must be more than 0");
      const since = days === undefined ? 0 : Math.floor(Date.now() / 1000 - days * 86400);
      const from = str(args, "from")?.trim().replace(/^@/, "") || null;
      const rows = await db
        .query<
          { kind: "sent" | "shared"; at: number; message: string | null; read_at: number | null; doc_id: number; slug: string; title: string; language: string; sender: string },
          [number, number, string | null, string | null, number, number, string | null, string | null, number]
        >(
          `SELECT * FROM (
             SELECT 'sent' AS kind, s.created_at AS at, s.message, s.read_at, d.id AS doc_id, d.slug, d.title, d.language, u.handle AS sender
             FROM document_sends s JOIN documents d ON d.id = s.doc_id JOIN users u ON u.id = s.sender_id
             WHERE s.recipient_id = ? AND s.created_at >= ? AND (? IS NULL OR u.handle = ? COLLATE NOCASE)
             UNION ALL
             SELECT 'shared', sh.created_at, NULL, NULL, d.id, d.slug, d.title, d.language, u.handle
             FROM document_shares sh JOIN documents d ON d.id = sh.doc_id JOIN users u ON u.id = sh.shared_by
             WHERE sh.user_id = ? AND sh.created_at >= ? AND (? IS NULL OR u.handle = ? COLLATE NOCASE)
           ) ORDER BY at DESC LIMIT ?`
        )
        .all(user.id, since, from, from, user.id, since, from, from, limit + 1);
      // A sent paste can later become private or leave the group: only list what the user can still open.
      const visible: typeof rows = [];
      for (const r of rows) {
        const doc = await db.query<Document, [number]>("SELECT * FROM documents WHERE id = ?").get(r.doc_id);
        if (doc && (await canViewDoc(doc, user.id))) visible.push(r);
      }
      const scope = `${from ? ` from @${from}` : ""}${days === undefined ? "" : ` in the last ${days} day${days === 1 ? "" : "s"}`}`;
      if (visible.length === 0) return text(`Nothing sent or shared with you${scope}.`);
      const lines = visible.slice(0, limit).map((r) => {
        const what = r.kind === "sent" ? `sent by @${r.sender}${r.read_at ? "" : " (unread)"}` : `shared by @${r.sender}`;
        const msg = r.message ? `\n  “${r.message.replace(/\s+/g, " ").trim()}”` : "";
        return `- ${r.title} — slug ${r.slug} · ${r.language} · ${what} · ${date(r.at)}${msg}`;
      });
      const more = rows.length > limit ? "\n…and more; raise limit to see them." : "";
      return text(`Sent or shared with you${scope}:\n${lines.join("\n")}${more}`);
    },
  },
  {
    name: "paste_history",
    title: "Paste version history",
    description:
      "List a paste's saved versions, newest first: version number, when, who, and title. Quick saves by one person within a few minutes are folded into one version. " +
      "Use diff_paste to see what changed, e.g. \"what changed in this checklist since Monday?\".",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Paste slug or URL." },
        limit: { type: "number", description: "1–50, default 20." },
      },
      required: ["slug"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(user, args) {
      const doc = await loadDoc(slugOf(args));
      if (!(await canViewDoc(doc, user.id))) fail(`Paste ${doc.slug} not found`);
      const limit = Math.max(1, Math.min(num(args, "limit") ?? 20, 50));
      const revs = await listRevisions(doc.id, limit);
      if (revs.length === 0) return text(`"${doc.title}" has no saved history yet (it hasn't changed since history started being kept).`);
      const lines = revs.map((r) => {
        const who = r.editor_handle ? `@${r.editor_handle}` : "before history was kept";
        return `- version ${r.version} · ${date(r.version)} · ${who} · "${r.title}"${r.version === doc.updated_at ? " (current)" : ""}`;
      });
      return text(`History of "${doc.title}" (${pasteUrl(doc.slug)}):\n${lines.join("\n")}`);
    },
  },
  {
    name: "diff_paste",
    title: "Diff paste versions",
    description:
      "Show what changed in a paste as a unified diff. Compare from `since` (an ISO date/time, e.g. \"2026-11-30\") or `days` ago, or from a specific `from` version, to `to` (default: the current version). " +
      "With none of those, shows the latest change. Diagrams are compared by their labels.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Paste slug or URL." },
        since: { type: "string", description: "ISO date or date-time: compare the version current then with `to`." },
        days: { type: "number", description: "Compare the version from this many days ago with `to`." },
        from: { type: "number", description: "Version number to compare from (see paste_history)." },
        to: { type: "number", description: "Version number to compare to. Default: current." },
      },
      required: ["slug"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(user, args) {
      const doc = await loadDoc(slugOf(args));
      if (!(await canViewDoc(doc, user.id))) fail(`Paste ${doc.slug} not found`);
      const toV = num(args, "to");
      const to = toV !== undefined ? await getRevision(doc.id, toV) : await getRevision(doc.id, doc.updated_at);
      if (toV !== undefined && !to) fail(`Version ${toV} not found; use paste_history to see versions.`);
      const target = to ?? { title: doc.title, content: doc.content, language: doc.language, version: doc.updated_at };

      const fromV = num(args, "from");
      const sinceRaw = str(args, "since")?.trim();
      const days = num(args, "days");
      let since: number | undefined;
      if (sinceRaw) {
        const t = Date.parse(sinceRaw);
        if (Number.isNaN(t)) fail("since must be an ISO date or date-time, e.g. 2026-11-30");
        since = Math.floor(t / 1000);
      } else if (days !== undefined) {
        if (days <= 0) fail("days must be more than 0");
        since = Math.floor(Date.now() / 1000 - days * 86400);
      }

      let base;
      if (fromV !== undefined) {
        base = await getRevision(doc.id, fromV);
        if (!base) fail(`Version ${fromV} not found; use paste_history to see versions.`);
      } else if (since !== undefined) {
        base = await revisionAt(doc.id, since);
        if (base && base.version > since) {
          // Nothing recorded from back then: the paste is newer, or changed before history was kept.
          if (doc.created_at >= since) base = null;
        }
      } else {
        base = await previousRevision(doc.id, target.version);
        if (!base) return text(`"${doc.title}" has no earlier version to compare with.`);
      }

      const d = diffVersions(base ?? null, target);
      const fromLabel = base ? `version ${base.version} (${date(base.version)})` : "(empty: before the paste existed)";
      const toLabel = `version ${target.version} (${date(target.version)})${target.version === doc.updated_at ? " current" : ""}`;
      const head = [
        `"${doc.title}" — ${pasteUrl(doc.slug)}`,
        `${d.added} line${d.added === 1 ? "" : "s"} added, ${d.removed} removed.`,
        d.title_changed ? `Title changed: "${d.title_changed.from}" → "${d.title_changed.to}".` : "",
      ].filter(Boolean);
      const unified = formatUnified(d, { from: fromLabel, to: toLabel });
      const MAX = 12000;
      const body = unified.length > MAX ? `${unified.slice(0, MAX)}\n…(diff truncated)` : unified;
      return text(`${head.join("\n")}\n\n${body}`);
    },
  },
  {
    name: "restore_paste_version",
    title: "Restore a paste version",
    description:
      "Make an earlier version of a paste current again (its title and content). The restore is saved as a new version, so it can be undone. " +
      "Only for pastes the user may edit, and only when the user asks. Pass expected_updated_at from read_paste so newer edits aren't overwritten.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Paste slug or URL." },
        version: { type: "number", description: "Version number from paste_history." },
        expected_updated_at: { type: "number", description: "The paste's updated_at you last saw." },
      },
      required: ["slug", "version"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    async run(user, args) {
      const doc = await loadDoc(slugOf(args));
      if (!(await canViewDoc(doc, user.id))) fail(`Paste ${doc.slug} not found`);
      const version = num(args, "version");
      if (version === undefined) fail("version is required");
      const rev = await getRevision(doc.id, version!);
      if (!rev) fail(`Version ${version} not found; use paste_history to see versions.`);
      const r = await updateDocument(user, doc.slug, { title: rev!.title, content: rev!.content, expected_updated_at: num(args, "expected_updated_at") }, { separateRevision: true });
      if (!r.ok) {
        if (r.status === 409) fail("The paste changed since you last read it. read_paste again, and check with the user before restoring.");
        if (r.status === 403) fail("You can't edit this paste.");
        fail(r.error);
      }
      const { doc: updated } = r as Extract<typeof r, { ok: true }>;
      return text(`Restored "${updated.title}" to version ${version} (now version ${updated.updated_at}): ${pasteUrl(updated.slug)}`);
    },
  },
  {
    name: "list_comments",
    title: "List comments",
    description:
      "Read comments people left on pastes. With slug: that paste's comment threads (ids, authors, which @claude requests are answered). " +
      "With for_claude: open requests addressed to Claude (comments with \"@claude\", e.g. \"@claude add an item for DKIM rotation\") on pastes the user can edit, oldest first. " +
      "After acting on a request, reply to it with add_comment; your reply marks it answered.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Paste slug or URL." },
        for_claude: { type: "boolean", description: "List open @claude requests across the user's pastes instead." },
        days: { type: "number", description: "With for_claude: only requests from the last N days." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(user, args) {
      if (args.for_claude === true) {
        const days = num(args, "days");
        if (days !== undefined && days <= 0) fail("days must be more than 0");
        const since = days === undefined ? 0 : Math.floor(Date.now() / 1000 - days * 86400);
        const reqs = await claudeRequests(user, since);
        if (reqs.length === 0) return text("No open @claude requests on your pastes.");
        const lines = reqs.map(
          (r) => `- comment ${r.id} on "${r.doc_title}" (slug ${r.doc_slug}) by @${r.author_handle} · ${date(r.created_at)}${r.parent_id ? ` · reply in thread ${r.parent_id}` : ""}\n  ${quote(r.body)}`
        );
        return text(`${reqs.length} open @claude request${reqs.length === 1 ? "" : "s"}:\n${lines.join("\n")}`);
      }
      if (args.slug === undefined) fail("Pass slug, or for_claude: true.");
      const doc = await loadDoc(slugOf(args));
      if (!(await canViewDoc(doc, user.id))) fail(`Paste ${doc.slug} not found`);
      const all = await listComments(doc.id);
      const roots = all.filter((c) => c.parent_id === null);
      if (roots.length === 0) return text(`No comments on "${doc.title}".`);
      const fmt = (c: CommentView, indent: string) => {
        const request = c.mentions_claude && c.via !== "claude" ? (isAnswered(c, all) ? " · @claude request (answered)" : " · @claude request (open)") : "";
        return `${indent}- [${c.id}] @${c.author_handle}${c.via === "claude" ? " (via Claude)" : ""} · ${date(c.created_at)}${c.edited_at ? " · edited" : ""}${request}\n${indent}  ${quote(c.body, indent + "  ")}`;
      };
      const blocks = roots.map((r) => [fmt(r, ""), ...all.filter((c) => c.parent_id === r.id).map((c) => fmt(c, "  "))].join("\n"));
      return text(`Comments on "${doc.title}" (${pasteUrl(doc.slug)}):\n\n${blocks.join("\n\n")}`);
    },
  },
  {
    name: "add_comment",
    title: "Comment on a paste",
    description:
      "Post a comment on a paste as the user (marked \"via Claude\"), or reply to a thread with reply_to. Use it to answer an @claude request after doing the work (that marks the request answered), " +
      "or when the user asks you to comment. @handles in the text notify those people.",
    inputSchema: {
      type: "object",
      properties: {
        slug: { type: "string", description: "Paste slug or URL." },
        body: { type: "string", description: "The comment (plain text, up to 4000 characters)." },
        reply_to: { type: "number", description: "Comment id to reply to (its thread)." },
      },
      required: ["slug", "body"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    async run(user, args) {
      const doc = await loadDoc(slugOf(args));
      const r = await addComment(user, doc, { body: args.body, parent_id: num(args, "reply_to"), via: "claude" });
      if (!r.ok) fail(r.status === 404 && r.error === "Not found" ? `Paste ${doc.slug} not found` : r.error);
      const { comment } = r as Extract<typeof r, { ok: true }>;
      return text(`${comment.parent_id ? `Replied in thread ${comment.parent_id}` : "Commented"} on "${doc.title}" (comment ${comment.id}): ${pasteUrl(doc.slug)}`);
    },
  },
  {
    name: "record_decision",
    title: "Record a decision",
    description:
      "Add a decision to a project's decision log: what was decided, why, the context and the options considered. " +
      "Call it when the user settles something worth remembering (a design choice, a trade-off, a policy), not for routine steps. " +
      "Each project has one log paste (\"Decisions: <project>\"), newest entry first; it's created on first use. " +
      "Personal logs are private; pass group to add to a group's shared log that every member can read.",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project or area, e.g. the repo name \"clippr\" or \"mail hardening\". Matching ignores case, \"-\", \"_\" and spaces." },
        title: { type: "string", description: "Short name for the decision, e.g. \"Send risky mail through a secondary relay\"." },
        decision: { type: "string", description: "What was decided." },
        why: { type: "string", description: "The reasons." },
        context: { type: "string", description: "Optional: the situation or problem that led to it." },
        options: { type: "array", items: { type: "string" }, description: "Optional: alternatives that were considered (including the chosen one)." },
        group: { type: ["string", "number"], description: "Group slug, name or id for a shared group log. Omit for a personal log." },
      },
      required: ["project", "title", "decision", "why"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    async run(user, args) {
      const group = args.group !== undefined && args.group !== null && args.group !== "" ? await resolveGroup(user, args.group) : null;
      const r = await recordDecision(user, args.project, args, group?.id ?? null);
      if (!r.ok) fail(r.status === 403 ? "You can't add to this decision log." : r.error);
      const { doc, created, count } = r as Extract<typeof r, { ok: true }>;
      const where = group ? `${group.name}'s shared log` : "your private log";
      return text(
        `${created ? "Started" : "Added to"} ${where} "${doc.title}" (${count} decision${count === 1 ? "" : "s"}): ${pasteUrl(doc.slug)}`
      );
    },
  },
  {
    name: "list_decisions",
    title: "List decisions",
    description:
      "Read decision logs. Without project: list every log the user can read (personal and their groups') with decision counts. " +
      "With project: the latest decisions on it, newest first. Check this before re-deciding something, e.g. \"why did we choose X?\".",
    inputSchema: {
      type: "object",
      properties: {
        project: { type: "string", description: "Project to read, e.g. \"clippr\"." },
        group: { type: ["string", "number"], description: "With project: read that group's shared log instead of the personal one." },
        limit: { type: "number", description: "Max decisions, 1–50, default 10." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    async run(user, args) {
      const project = str(args, "project")?.trim();
      if (!project) {
        const logs = await listDecisionLogs(user);
        if (logs.length === 0) return text("No decision logs yet. record_decision starts one.");
        const lines = logs.map((l) => {
          const n = splitEntries(l.content).length;
          const scope = l.group_name ? `group ${l.group_name} (${l.group_slug})` : "personal";
          return `- ${l.project_name} — ${scope} · ${n} decision${n === 1 ? "" : "s"} · updated ${date(l.updated_at)} · ${pasteUrl(l.slug)}`;
        });
        return text(`Decision logs:\n${lines.join("\n")}`);
      }
      const group = args.group !== undefined && args.group !== null && args.group !== "" ? await resolveGroup(user, args.group) : null;
      const found = await getDecisionLog(user, project, group?.id ?? null);
      if (!found || !(await canViewDoc(found.doc, user.id))) {
        const others = (await listDecisionLogs(user)).map((l) => `${l.project_name}${l.group_slug ? ` (group ${l.group_slug})` : ""}`);
        return text(
          `No ${group ? `${group.name} ` : "personal "}decision log for "${project}".` +
            (others.length ? ` Logs you have: ${others.join(", ")}.` : "")
        );
      }
      const limit = Math.max(1, Math.min(num(args, "limit") ?? 10, 50));
      const entries = splitEntries(found.doc.content);
      if (entries.length === 0) return text(`"${found.doc.title}" has no decisions yet: ${pasteUrl(found.doc.slug)}`);
      const more = entries.length > limit ? `\n\n…and ${entries.length - limit} older; raise limit or read_paste ${found.doc.slug}.` : "";
      return text(`${found.doc.title} (${entries.length} decision${entries.length === 1 ? "" : "s"}, newest first) — ${pasteUrl(found.doc.slug)}\n\n${entries.slice(0, limit).join("\n\n---\n\n")}${more}`);
    },
  },
];

/** A comment body on one line-wrapped block, indented under its bullet. */
function quote(body: string, indent = "  "): string {
  const MAX = 1500;
  const b = body.length > MAX ? `${body.slice(0, MAX)}…` : body;
  return b.split("\n").join(`\n${indent}`);
}

/** A sheet for Claude: each tab's computed table, then its formulas. */
function sheetSummary(wb: Workbook): string {
  const n = wb.sheets.length;
  const tabs = n > 1 ? ` with ${n} tabs (${wb.sheets.map((t) => t.name).join(", ")}; name one in set_cells like ${wb.sheets[1].name.includes(" ") ? `'${wb.sheets[1].name}'` : wb.sheets[1].name}!A1)` : "";
  return `Sheet${tabs} (computed values; pass raw: true to read_paste for the JSON):\n\n${renderWorkbook(wb)}`;
}

/** "Budget!B3" → { tab: "Budget", cell: "B3" }; "'My tab'!B3" unquotes; "B3" → tab null. */
function splitTabRef(ref: string): { tab: string | null; cell: string } | null {
  const i = ref.lastIndexOf("!");
  if (i < 0) return { tab: null, cell: ref.trim() };
  let tab = ref.slice(0, i).trim();
  const quoted = /^'(.*)'$/.exec(tab);
  if (quoted) tab = quoted[1].replace(/''/g, "'");
  if (!tab) return null;
  return { tab, cell: ref.slice(i + 1).trim() };
}

/** The `sheet` argument of set_cells / append_rows (null = the first tab). */
function tabArg(args: Record<string, unknown>): string | number | null {
  const v = args.sheet;
  return typeof v === "string" || typeof v === "number" ? v : null;
}

/** A tab's 0-based index, or an error message naming the tabs there are. */
function tabIndex(wb: Workbook, which: string | number | null): number | string {
  if (which === null) return 0;
  const i = findTab(wb, which);
  if (i >= 0) return i;
  return `This sheet has no tab "${which}". Its tabs: ${wb.sheets.map((t, n) => `${n + 1}. ${t.name}`).join(", ")}`;
}

async function sheetWrite(user: AuthUser, slug: string, change: SheetChange) {
  const doc = await loadDoc(slug);
  if (!(await canViewDoc(doc, user.id))) fail(`Paste ${slug} not found`);
  const r = await changeSheet(user, slug, change);
  if (!r.ok) {
    if (r.status === 403) fail("You can't change this sheet.");
    if (r.status === 400 && r.error === "This paste isn't a sheet") fail(`"${doc.title}" isn't a sheet (it's ${doc.language}).`);
    fail(r.error);
  }
  return r as Extract<typeof r, { ok: true }>;
}

async function checklistWrite(user: AuthUser, slug: string, change: ChecklistChange) {
  const doc = await loadDoc(slug);
  if (!(await canViewDoc(doc, user.id))) fail(`Paste ${slug} not found`);
  const r = await changeChecklist(user, slug, change);
  if (!r.ok) {
    if (r.status === 403) fail("You can't change this checklist.");
    if (r.status === 400 && r.error === "This paste isn't a checklist") fail(`"${doc.title}" isn't a checklist (it's ${doc.language}). Use update_paste for other pastes.`);
    fail(r.error);
  }
  return r as Extract<typeof r, { ok: true }>;
}
