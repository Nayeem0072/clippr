import { db } from "../db/client.js";
import { createDocument, updateDocument, type WriteError } from "./documentWrites.js";
import { topicKey } from "./memory.js";
import type { AuthUser, Document } from "../types/index.js";

/**
 * Decision logs: one Markdown paste per project ("Decisions: <project>") that Claude adds to with
 * record_decision whenever the user settles something: context, options, the choice and why.
 * Entries are `## YYYY-MM-DD — title` sections, newest first, so the paste reads top-down in the
 * web app and list_decisions can return the latest few. A personal log is a private paste; a
 * group log is a group paste that every member can read and add to (it's an ordinary paste,
 * so they can also edit it by hand).
 */

export const MAX_PROJECT = 100;
export const MAX_DECISION_TITLE = 200;
export const MAX_FIELD = 4000;
export const MAX_OPTIONS = 10;
export const MAX_OPTION = 300;

export type DecisionInput = {
  title: string;
  decision: string;
  why: string;
  context?: string;
  options?: string[];
};

export type DecisionLog = {
  id: number;
  owner_id: number;
  group_id: number | null;
  project_key: string;
  project_name: string;
  document_id: number;
};

export type DecisionLogListItem = DecisionLog & {
  slug: string;
  title: string;
  content: string;
  updated_at: number;
  group_name: string | null;
  group_slug: string | null;
};

type Fail = { ok: false; error: string };

export function normalizeProject(project: unknown): { ok: true; name: string; key: string } | Fail {
  if (typeof project !== "string") return { ok: false, error: "project is required" };
  const name = project.trim().replace(/\s+/g, " ").replace(/^\/+|\/+$/g, "");
  if (!name) return { ok: false, error: "project is required" };
  if (name.length > MAX_PROJECT) return { ok: false, error: `project must be at most ${MAX_PROJECT} characters` };
  const key = topicKey(name);
  if (!key.replace(/\//g, "")) return { ok: false, error: "project needs at least one letter or digit" };
  return { ok: true, name, key };
}

export function validateDecision(input: Record<string, unknown>): { ok: true; decision: DecisionInput } | Fail {
  const field = (k: string, required: boolean, max: number): string | undefined | Fail => {
    const v = input[k];
    if (v === undefined || v === null || (typeof v === "string" && !v.trim())) {
      return required ? { ok: false, error: `${k} is required` } : undefined;
    }
    if (typeof v !== "string") return { ok: false, error: `${k} must be a string` };
    if (v.trim().length > max) return { ok: false, error: `${k} must be at most ${max} characters` };
    return v.trim();
  };
  const title = field("title", true, MAX_DECISION_TITLE);
  const decision = field("decision", true, MAX_FIELD);
  const why = field("why", true, MAX_FIELD);
  const context = field("context", false, MAX_FIELD);
  for (const v of [title, decision, why, context]) if (v && typeof v === "object") return v;

  let options: string[] | undefined;
  if (input.options !== undefined && input.options !== null) {
    if (!Array.isArray(input.options) || input.options.some((o) => typeof o !== "string")) {
      return { ok: false, error: "options must be a list of strings" };
    }
    options = (input.options as string[]).map((o) => o.trim().replace(/\s+/g, " ")).filter(Boolean);
    if (options.length > MAX_OPTIONS) return { ok: false, error: `at most ${MAX_OPTIONS} options` };
    if (options.some((o) => o.length > MAX_OPTION)) return { ok: false, error: `each option must be at most ${MAX_OPTION} characters` };
    if (options.length === 0) options = undefined;
  }
  return {
    ok: true,
    decision: { title: (title as string).replace(/\s+/g, " "), decision: decision as string, why: why as string, context: context as string | undefined, options },
  };
}

const isoDay = (ts: number) => new Date(ts * 1000).toISOString().slice(0, 10);

/** One log entry as Markdown. */
export function renderDecision(d: DecisionInput, by: string, now = Math.floor(Date.now() / 1000)): string {
  const parts = [`## ${isoDay(now)} — ${d.title}`, "", `**Decision:** ${d.decision}`, "", `**Why:** ${d.why}`];
  if (d.context) parts.push("", `**Context:** ${d.context}`);
  if (d.options?.length) parts.push("", "**Options considered:**", ...d.options.map((o) => `- ${o}`));
  parts.push("", `_Recorded by @${by}_`);
  return parts.join("\n");
}

export function logHeader(project: string): string {
  return `# Decisions: ${project}\n\nDecisions made on ${project}, newest first. Claude adds to this with record_decision.\n`;
}

/** Insert an entry above the newest one (the first `## ` heading), or at the end if there are none. */
export function insertEntry(content: string, entry: string): string {
  const m = /^## /m.exec(content);
  if (!m) return `${content.replace(/\s+$/, "")}\n\n${entry}\n`;
  const before = content.slice(0, m.index).replace(/\s+$/, "");
  const after = content.slice(m.index);
  return `${before ? `${before}\n\n` : ""}${entry}\n\n${after}`;
}

/** The `## ` sections of a log, in the order they appear (newest first). */
export function splitEntries(content: string): string[] {
  const starts: number[] = [];
  const re = /^## /gm;
  for (let m = re.exec(content); m; m = re.exec(content)) starts.push(m.index);
  return starts.map((s, i) => content.slice(s, starts[i + 1] ?? content.length).trim());
}

async function isMember(groupId: number, userId: number) {
  return !!(await db
    .query<{ x: number }, [number, number]>("SELECT 1 AS x FROM group_members WHERE group_id = ? AND user_id = ?")
    .get(groupId, userId));
}

function findLog(user: AuthUser, key: string, groupId: number | null) {
  return groupId === null
    ? db.query<DecisionLog, [number, string]>("SELECT * FROM decision_logs WHERE owner_id = ? AND group_id IS NULL AND project_key = ?").get(user.id, key)
    : db.query<DecisionLog, [number, string]>("SELECT * FROM decision_logs WHERE group_id = ? AND project_key = ?").get(groupId, key);
}

/** The log for a project (personal, or a group the user is in), if there is one. */
export async function getDecisionLog(user: AuthUser, project: string, groupId: number | null): Promise<{ log: DecisionLog; doc: Document } | null> {
  const p = normalizeProject(project);
  if (!p.ok) return null;
  if (groupId !== null && !(await isMember(groupId, user.id))) return null;
  const log = await findLog(user, p.key, groupId);
  if (!log) return null;
  const doc = await db.query<Document, [number]>("SELECT * FROM documents WHERE id = ?").get(log.document_id);
  return doc ? { log, doc } : null;
}

/** Find or create the log paste. Group logs need membership; they stay group pastes in that group. */
async function ensureDecisionLog(
  user: AuthUser,
  project: { name: string; key: string },
  groupId: number | null
): Promise<{ ok: true; log: DecisionLog; doc: Document; created: boolean } | WriteError> {
  if (groupId !== null && !(await isMember(groupId, user.id))) return { ok: false, status: 403, error: "You are not a member of that group" };
  const existing = await findLog(user, project.key, groupId);
  if (existing) {
    const doc = await db.query<Document, [number]>("SELECT * FROM documents WHERE id = ?").get(existing.document_id);
    if (doc) return { ok: true, log: existing, doc, created: false };
  }
  const r = await createDocument(user, {
    title: `Decisions: ${project.name}`,
    content: logHeader(project.name),
    language: "markdown",
    privacy: groupId === null ? "private" : "group",
    group_id: groupId,
  });
  if (!r.ok) return r;
  try {
    await db
      .prepare("INSERT INTO decision_logs (owner_id, group_id, project_key, project_name, document_id) VALUES (?, ?, ?, ?, ?)")
      .run(user.id, groupId, project.key, project.name, r.doc.id);
  } catch {
    // Someone created the same log a moment ago (unique index): use theirs, drop ours.
    await db.prepare("DELETE FROM documents WHERE id = ?").run(r.doc.id);
    const log = await findLog(user, project.key, groupId);
    const doc = log && (await db.query<Document, [number]>("SELECT * FROM documents WHERE id = ?").get(log.document_id));
    if (!log || !doc) return { ok: false, status: 409, error: "Couldn't create the decision log; try again" };
    return { ok: true, log, doc, created: false };
  }
  const log = (await findLog(user, project.key, groupId))!;
  return { ok: true, log, doc: r.doc, created: true };
}

/**
 * Add a decision to the project's log (creating the log on first use). The entry is inserted
 * into the latest version: if someone saved the paste in between, it's re-applied to theirs.
 */
export async function recordDecision(
  user: AuthUser,
  projectRaw: unknown,
  input: Record<string, unknown>,
  groupId: number | null
): Promise<{ ok: true; doc: Document; log: DecisionLog; created: boolean; count: number } | WriteError> {
  const project = normalizeProject(projectRaw);
  if (!project.ok) return { ok: false, status: 400, error: project.error };
  const v = validateDecision(input);
  if (!v.ok) return { ok: false, status: 400, error: v.error };
  const entry = renderDecision(v.decision, user.handle);

  const ensured = await ensureDecisionLog(user, project, groupId);
  if (!ensured.ok) return ensured;
  let doc = ensured.doc;
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await updateDocument(user, doc.slug, { content: insertEntry(doc.content, entry), expected_updated_at: doc.updated_at });
    if (r.ok) return { ok: true, doc: r.doc, log: ensured.log, created: ensured.created, count: splitEntries(r.doc.content).length };
    if (r.status !== 409 || !r.doc) return r;
    doc = r.doc;
  }
  return { ok: false, status: 409, error: "This decision log keeps changing; try again" };
}

/** Every log the user can read: their personal ones and those of their groups, most recently changed first. */
export function listDecisionLogs(user: AuthUser): Promise<DecisionLogListItem[]> {
  return db
    .query<DecisionLogListItem, [number, number]>(
      `SELECT l.*, d.slug, d.title, d.content, d.updated_at, g.name AS group_name, g.slug AS group_slug
       FROM decision_logs l
       JOIN documents d ON d.id = l.document_id
       LEFT JOIN groups g ON g.id = l.group_id
       WHERE (l.group_id IS NULL AND l.owner_id = ?)
          OR (l.group_id IS NOT NULL AND d.privacy = 'group' AND d.group_id = l.group_id
              AND l.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?))
       ORDER BY d.updated_at DESC, l.id DESC`
    )
    .all(user.id, user.id);
}
