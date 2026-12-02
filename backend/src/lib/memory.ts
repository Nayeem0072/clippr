import { db } from "../db/client.js";
import { createDocument, updateDocument, type WriteError } from "./documentWrites.js";
import type { AuthUser, Collection, Document } from "../types/index.js";

/**
 * The memory vault: a personal collection (default name "memory") of private Markdown notes that
 * Claude writes through the MCP server, plus an auto-maintained "Memory Index" paste that lists
 * them grouped by topic. Topics may be paths ("projects/clippr") and nest in the index.
 */

export const VAULT_COLLECTION_NAME = "memory";
export const INDEX_TITLE = "Memory Index";
export const MAX_TITLE = 200;
export const MAX_TOPIC = 100;
export const MAX_SUMMARY = 300;
export const MAX_TAGS = 20;
export const MAX_TAG = 40;

export type Vault = { collection: Collection; indexDoc: Document };

type MemoryMeta = { topic?: unknown; tags?: unknown; summary?: unknown };
type CleanMeta = { topic: string | null; tags: string[]; summary: string | null };
type Err = { ok: false; status: WriteError["status"]; error: string };

export function normalizeTopic(topic: unknown): string | null {
  if (typeof topic !== "string") return null;
  const t = topic
    .split("/")
    .map((s) => s.trim().replace(/\s+/g, " "))
    .filter(Boolean)
    .join("/");
  return t ? t.slice(0, MAX_TOPIC) : null;
}

/** A topic's matching key: per `/` segment, lowercase with `-`, `_`, `.` and spaces removed ("Projects/E-Mail" → "projects/email"). */
export function topicKey(topic: string): string {
  return topic
    .split("/")
    .map((s) => s.toLowerCase().replace(/[-_.\s]+/g, ""))
    .join("/");
}

const isUnder = (key: string, base: string) => key === base || key.startsWith(`${base}/`);

/**
 * The topics (with their sub-topics) a query refers to, ignoring case, `-`, `_`, `.` and spaces.
 * First a match from the root ("projects/email" → "projects/e-mail" and "projects/e-mail/api");
 * failing that, a match on any run of segments ("email" → "projects/e-mail", "work/email").
 */
export function matchTopics(query: string, topics: string[]): string[] {
  const q = topicKey(normalizeTopic(query) ?? "");
  if (!q) return [];
  const keyed = topics.map((t) => [t, topicKey(t)] as const);
  const direct = keyed.filter(([, k]) => isUnder(k, q));
  if (direct.length) return direct.map(([t]) => t);

  const qs = q.split("/");
  const bases = new Set<string>();
  for (const [, k] of keyed) {
    const ks = k.split("/");
    for (let end = qs.length; end <= ks.length; end++) {
      if (ks.slice(end - qs.length, end).join("/") === q) bases.add(ks.slice(0, end).join("/"));
    }
  }
  return keyed.filter(([, k]) => [...bases].some((b) => isUnder(k, b))).map(([t]) => t);
}

/**
 * Spell a new topic like the existing ones it matches, so "projects/email/api" is filed under an
 * existing "projects/e-mail" as "projects/e-mail/api". Only matches from the root count: a
 * different parent ("work/email") stays a separate topic.
 */
export function canonicalTopic(topic: string, existing: string[]): string {
  const spelled = new Map<string, string[]>(); // prefix key → existing spelling
  for (const t of [...existing].sort()) {
    const parts = t.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const key = topicKey(parts.slice(0, i).join("/"));
      if (!spelled.has(key)) spelled.set(key, parts.slice(0, i));
    }
  }
  const parts = topic.split("/");
  let out = parts;
  for (let i = 1; i <= parts.length; i++) {
    const hit = spelled.get(topicKey(parts.slice(0, i).join("/")));
    if (!hit) break;
    out = [...hit, ...parts.slice(i)];
  }
  return out.join("/");
}

export function normalizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const out: string[] = [];
  for (const t of tags) {
    if (typeof t !== "string") continue;
    const tag = t.trim().replace(/^#+/, "").toLowerCase().replace(/\s+/g, "-").slice(0, MAX_TAG);
    if (tag && !out.includes(tag)) out.push(tag);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

function cleanMeta(meta: MemoryMeta): CleanMeta {
  const summary = typeof meta.summary === "string" ? meta.summary.trim().replace(/\s+/g, " ").slice(0, MAX_SUMMARY) : "";
  return { topic: normalizeTopic(meta.topic), tags: normalizeTags(meta.tags), summary: summary || null };
}

const getVaultRow = db.query<{ collection_id: number | null; index_document_id: number | null }, [number]>(
  "SELECT collection_id, index_document_id FROM memory_vault WHERE user_id = ?"
);

/** The user's vault, creating the collection and index paste on first use (or if they were deleted). */
export async function ensureVault(user: AuthUser): Promise<Vault> {
  const row = await getVaultRow.get(user.id);

  let collection: Collection | null = null;
  if (row?.collection_id) {
    collection = await db.query<Collection, [number, number]>(
      "SELECT * FROM collections WHERE id = ? AND owner_id = ? AND group_id IS NULL"
    ).get(row.collection_id, user.id);
  }
  if (!collection) {
    // Reuse a personal collection the user already called "memory".
    collection = await db.query<Collection, [number, string]>(
      "SELECT * FROM collections WHERE owner_id = ? AND group_id IS NULL AND name = ? COLLATE NOCASE ORDER BY id LIMIT 1"
    ).get(user.id, VAULT_COLLECTION_NAME);
  }
  if (!collection) {
    const r = await db.prepare("INSERT INTO collections (name, owner_id, group_id) VALUES (?, ?, NULL)").run(VAULT_COLLECTION_NAME, user.id);
    collection = (await db.query<Collection, [number]>("SELECT * FROM collections WHERE id = ?").get(r.lastInsertRowid))!;
  }

  let indexDoc: Document | null = null;
  if (row?.index_document_id) {
    indexDoc = await db.query<Document, [number, number]>(
      "SELECT * FROM documents WHERE id = ? AND owner_id = ?"
    ).get(row.index_document_id, user.id);
  }
  let created = false;
  if (!indexDoc) {
    const r = await createDocument(user, {
      title: INDEX_TITLE,
      content: `# ${INDEX_TITLE}\n\n_No memories yet._\n`,
      language: "markdown",
      privacy: "private",
      collection_id: collection.id,
    });
    if (!r.ok) throw new Error(`Could not create memory index: ${r.error}`);
    indexDoc = r.doc;
    created = true;
  } else if (indexDoc.collection_id !== collection.id) {
    await db.prepare("UPDATE documents SET collection_id = ? WHERE id = ?").run(collection.id, indexDoc.id);
    indexDoc = { ...indexDoc, collection_id: collection.id };
  }

  if (!row || row.collection_id !== collection.id || row.index_document_id !== indexDoc.id) {
    await db
      .prepare(
        `INSERT INTO memory_vault (user_id, collection_id, index_document_id) VALUES (?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET collection_id = excluded.collection_id, index_document_id = excluded.index_document_id`
      )
      .run(user.id, collection.id, indexDoc.id);
  }
  const vault = { collection, indexDoc };
  // A reused "memory" collection may already hold notes: list them straight away.
  if (created) return { collection, indexDoc: await rebuildIndex(user, vault) };
  return vault;
}

export type MemoryListItem = {
  id: number;
  slug: string;
  title: string;
  created_at: number;
  updated_at: number;
  topic: string | null;
  tags: string[];
  summary: string | null;
};

/** Every note in the vault (the user's own pastes in the collection, minus the index). */
export async function listMemories(user: AuthUser, vault: Vault): Promise<MemoryListItem[]> {
  const rows = await db
    .query<Omit<MemoryListItem, "tags"> & { tags: string | null }, [number, number, number]>(
      `SELECT d.id, d.slug, d.title, d.created_at, d.updated_at, m.topic, m.tags, m.summary
       FROM documents d LEFT JOIN memory_entries m ON m.document_id = d.id
       WHERE d.collection_id = ? AND d.owner_id = ? AND d.id != ?
       ORDER BY d.created_at DESC, d.id DESC`
    )
    .all(vault.collection.id, user.id, vault.indexDoc.id);
  return rows.map((r) => {
    let tags: string[] = [];
    try { tags = normalizeTags(JSON.parse(r.tags ?? "[]")); } catch { /* ignore */ }
    return { ...r, tags };
  });
}

const day = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 10);
const escapeLinkText = (s: string) => s.replace(/([\[\]\\])/g, "\\$1");

export const UNCATEGORIZED = "Uncategorized";
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Notes grouped by topic (no topic = Uncategorized), topics sorted A–Z with Uncategorized last. */
function groupByTopic(items: MemoryListItem[]): [string, MemoryListItem[]][] {
  const groups = new Map<string, MemoryListItem[]>();
  for (const it of items) {
    const key = it.topic ?? UNCATEGORIZED;
    groups.set(key, [...(groups.get(key) ?? []), it]);
  }
  return [...groups.entries()].sort(([a], [b]) => {
    if (a === UNCATEGORIZED) return 1;
    if (b === UNCATEGORIZED) return -1;
    return a.localeCompare(b, undefined, { sensitivity: "base" });
  });
}

/**
 * The Markdown of the index paste: notes grouped (and nested) by topic, newest first.
 * With `title`, it renders a part of the index (a topic) for the memory_index tool instead.
 */
export function renderIndex(items: MemoryListItem[], now = Math.floor(Date.now() / 1000), opts: { title?: string } = {}): string {
  const lines = [`# ${opts.title ?? INDEX_TITLE}`, ""];
  if (items.length === 0) {
    lines.push("_No memories yet._", "");
    return lines.join("\n");
  }
  lines.push(
    opts.title
      ? `_${plural(items.length, "note")}_`
      : `_${plural(items.length, "note")} · updated ${day(now)} · maintained automatically; edits here are overwritten._`,
    ""
  );

  const groups = groupByTopic(items);

  // Emit a heading for each path segment the previous topic didn't share.
  let prev: string[] = [];
  for (const [topic, notes] of groups) {
    const parts = topic === UNCATEGORIZED ? [UNCATEGORIZED] : topic.split("/");
    let shared = 0;
    while (shared < prev.length && shared < parts.length && prev[shared].toLowerCase() === parts[shared].toLowerCase()) shared++;
    if (shared === parts.length) shared = parts.length - 1; // same topic as a parent heading: re-open it
    for (let i = shared; i < parts.length; i++) {
      lines.push(`${"#".repeat(Math.min(2 + i, 6))} ${parts[i]}`, "");
    }
    prev = parts;
    for (const it of notes) {
      let line = `- ${day(it.created_at)} · [${escapeLinkText(it.title)}](/docs/${it.slug})`;
      if (it.summary) line += ` — ${it.summary}`;
      if (it.tags.length) line += ` · ${it.tags.map((t) => `\`#${t}\``).join(" ")}`;
      lines.push(line);
    }
    lines.push("");
  }
  return lines.join("\n");
}

/** A short list of topics with note counts, for memory_index on a large vault. */
export function renderOverview(items: MemoryListItem[]): string {
  const groups = groupByTopic(items);
  const lines = [
    `# ${INDEX_TITLE} (overview)`,
    "",
    `_${plural(items.length, "note")} in ${plural(groups.length, "topic")}. Call memory_index with \`topic\` set to one of these to list its notes. ` +
      `Case, "-", "_" and spaces are ignored, and the last part alone works ("clippr" finds "projects/clippr")._`,
    "",
  ];
  for (const [topic, notes] of groups) {
    const latest = Math.max(...notes.map((n) => n.updated_at));
    lines.push(`- ${topic} — ${plural(notes.length, "note")} · latest ${day(latest)}`);
  }
  lines.push("");
  return lines.join("\n");
}

/** Distinct topics in a list of notes. */
export const topicsOf = (items: MemoryListItem[]) => [...new Set(items.flatMap((i) => (i.topic ? [i.topic] : [])))];

export async function rebuildIndex(user: AuthUser, vault: Vault): Promise<Document> {
  const content = renderIndex(await listMemories(user, vault));
  if (content === vault.indexDoc.content) return vault.indexDoc;
  const r = await updateDocument(user, vault.indexDoc.slug, { content });
  if (!r.ok) throw new Error(`Could not update memory index: ${r.error}`);
  return r.doc;
}

async function upsertEntry(docId: number, userId: number, meta: CleanMeta) {
  await db
    .prepare(
      `INSERT INTO memory_entries (document_id, user_id, topic, tags, summary) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (document_id) DO UPDATE SET topic = excluded.topic, tags = excluded.tags, summary = excluded.summary`
    )
    .run(docId, userId, meta.topic, JSON.stringify(meta.tags), meta.summary);
}

export type TopicAdjusted = { from: string; to: string };

/** Respell meta.topic like an existing topic it matches (ignoring the note itself). */
async function canonicalizeMeta(user: AuthUser, vault: Vault, meta: CleanMeta, docId: number): Promise<TopicAdjusted | undefined> {
  if (!meta.topic) return undefined;
  const existing = topicsOf((await listMemories(user, vault)).filter((m) => m.id !== docId));
  const to = canonicalTopic(meta.topic, existing);
  if (to === meta.topic) return undefined;
  const from = meta.topic;
  meta.topic = to;
  return { from, to };
}

export async function saveMemory(
  user: AuthUser,
  input: { title?: unknown; content?: unknown } & MemoryMeta
): Promise<{ ok: true; doc: Document; vault: Vault; topicAdjusted?: TopicAdjusted } | Err> {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title) return { ok: false, status: 400, error: "title is required" };
  if (title.length > MAX_TITLE) return { ok: false, status: 400, error: `title must be at most ${MAX_TITLE} characters` };
  if (typeof input.content !== "string" || !input.content.trim()) return { ok: false, status: 400, error: "content is required" };

  const vault = await ensureVault(user);
  const r = await createDocument(user, {
    title,
    content: input.content,
    language: "markdown",
    privacy: "private",
    collection_id: vault.collection.id,
  });
  if (!r.ok) return r;
  const meta = cleanMeta(input);
  const topicAdjusted = await canonicalizeMeta(user, vault, meta, r.doc.id);
  await upsertEntry(r.doc.id, user.id, meta);
  const indexDoc = await rebuildIndex(user, vault);
  return { ok: true, doc: r.doc, vault: { ...vault, indexDoc }, topicAdjusted };
}

export async function updateMemory(
  user: AuthUser,
  slug: string,
  input: { title?: unknown; content?: unknown; append?: unknown; expected_updated_at?: unknown } & MemoryMeta
): Promise<{ ok: true; doc: Document; topicAdjusted?: TopicAdjusted } | Err> {
  const vault = await ensureVault(user);
  const doc = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(slug);
  if (!doc || doc.owner_id !== user.id) return { ok: false, status: 404, error: "Memory not found" };
  if (doc.id === vault.indexDoc.id) return { ok: false, status: 400, error: "The memory index is maintained automatically" };
  if (doc.collection_id !== vault.collection.id) {
    return { ok: false, status: 400, error: "That paste isn't in your memory collection; use update_paste instead" };
  }

  const patch: { title?: string; content?: string; expected_updated_at?: unknown } = {};
  if (input.title !== undefined) {
    const title = typeof input.title === "string" ? input.title.trim() : "";
    if (!title || title.length > MAX_TITLE) return { ok: false, status: 400, error: `title must be 1–${MAX_TITLE} characters` };
    patch.title = title;
  }
  if (input.content !== undefined && input.append !== undefined) {
    return { ok: false, status: 400, error: "Send either content or append, not both" };
  }
  if (input.content !== undefined) {
    if (typeof input.content !== "string" || !input.content.trim()) return { ok: false, status: 400, error: "content can't be empty" };
    patch.content = input.content;
  }
  if (input.append !== undefined) {
    if (typeof input.append !== "string" || !input.append.trim()) return { ok: false, status: 400, error: "append can't be empty" };
    patch.content = `${doc.content.replace(/\s+$/, "")}\n\n${input.append.replace(/^\s+/, "")}`;
  }
  if (input.expected_updated_at !== undefined) patch.expected_updated_at = input.expected_updated_at;

  const metaChanged = input.topic !== undefined || input.tags !== undefined || input.summary !== undefined;
  if (!patch.title && patch.content === undefined && !metaChanged) return { ok: false, status: 400, error: "Nothing to update" };

  let updated = doc;
  if (patch.title !== undefined || patch.content !== undefined) {
    const r = await updateDocument(user, slug, patch);
    if (!r.ok) return r;
    updated = r.doc;
  }
  let topicAdjusted: TopicAdjusted | undefined;
  if (metaChanged) {
    const current = await db
      .query<{ topic: string | null; tags: string; summary: string | null }, [number]>(
        "SELECT topic, tags, summary FROM memory_entries WHERE document_id = ?"
      )
      .get(doc.id);
    let currentTags: unknown = [];
    try { currentTags = JSON.parse(current?.tags ?? "[]"); } catch { /* ignore */ }
    const meta = cleanMeta({
      topic: input.topic !== undefined ? input.topic : current?.topic,
      tags: input.tags !== undefined ? input.tags : currentTags,
      summary: input.summary !== undefined ? input.summary : current?.summary,
    });
    if (input.topic !== undefined) topicAdjusted = await canonicalizeMeta(user, vault, meta, doc.id);
    await upsertEntry(doc.id, user.id, meta);
  }
  await rebuildIndex(user, vault);
  return { ok: true, doc: updated, topicAdjusted };
}
