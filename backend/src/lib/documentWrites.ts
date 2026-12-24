import { db } from "../db/client.js";
import { generateSlug } from "./slug.js";
import { highlightCode } from "./highlight.js";
import { canCheckDoc, canEditDoc } from "./docAccess.js";
import { canFileInCollection, getCollection, stillFits } from "./collections.js";
import { isDiagram, sanitizePreviewSvg, validateDiagram } from "./diagram.js";
import { isChecklist, parseChecklist, serializeChecklist, validateChecklist, type ChecklistItem } from "./checklist.js";
import { applyCellChanges, checkSheet, isSheet, parseSheet, serializeSheet, validateSheet, workbookOf, type CellChange, type Workbook } from "./sheet.js";
import { ensureBaseline, recordRevision } from "./revisions.js";
import { recordActivity } from "./focus.js";
import { LINK_DAYS_ERROR, isLinkDays, openLink, removeLink } from "./secretLinks.js";
import type { AuthUser, Document } from "../types/index.js";

/**
 * Creating and editing pastes, shared by the REST routes (routes/documents.ts) and the MCP
 * tools (mcp/tools.ts) so both enforce exactly the same rules.
 */

export type WriteError = { ok: false; status: 400 | 403 | 404 | 409; error: string; doc?: Document };

/** Internal columns never sent to clients (search_text is derived; preview_svg is only for OG images). */
export function publicDoc<T extends Document>(doc: T): Omit<T, "search_text" | "preview_svg"> {
  const { search_text: _s, preview_svg: _p, ...rest } = doc;
  return rest;
}

/** A paste's kind can't change after creation: a diagram stays a diagram, a sheet a sheet. */
export function pasteKind(language: string): "diagram" | "checklist" | "sheet" | "code" {
  return isDiagram(language) ? "diagram" : isChecklist(language) ? "checklist" : isSheet(language) ? "sheet" : "code";
}

/**
 * `updated_at` doubles as the paste's version (409 checks, /latest polling). It has 1-second
 * resolution, so every write moves it forward at least one second; two saves in the same second
 * would otherwise look like no change.
 */
export const NEXT_VERSION = "MAX(unixepoch(), updated_at + 1)";

const PRIVACIES = ["public", "group", "private"];

async function isMember(groupId: number, userId: number): Promise<boolean> {
  const row = await db
    .query<{ user_id: number }, [number, number]>("SELECT user_id FROM group_members WHERE group_id = ? AND user_id = ?")
    .get(groupId, userId);
  return !!row;
}

export type CreateInput = {
  title?: string;
  content?: string;
  language?: string;
  privacy?: string;
  group_id?: number | null;
  collection_id?: number | null;
  preview_svg?: unknown;
  /** Start empty (Mux's quick create): `content` is ignored and the kind's blank content is stored. */
  blank?: boolean;
  /** Private pastes: also make a secret link that is open for this many days. */
  link_days?: unknown;
};

/** What a brand-new, empty paste of this kind holds. Code, Markdown and checklists are "" (no items). */
export function blankContent(language: string): string {
  switch (pasteKind(language)) {
    case "sheet":
      return serializeSheet(workbookOf({ header: true, rows: [[""]] }));
    case "diagram":
      return JSON.stringify({ type: "excalidraw", version: 2, elements: [], appState: {}, files: {} });
    default:
      return "";
  }
}

export async function createDocument(
  me: AuthUser,
  input: CreateInput
): Promise<{ ok: true; doc: Document } | WriteError> {
  const { title, language = "plaintext", privacy = "public", group_id, preview_svg, collection_id, link_days } = input ?? {};
  const blank = input?.blank === true;
  const content = blank ? blankContent(language) : input?.content;

  if (!content && !blank) return { ok: false, status: 400, error: "content is required" };
  let searchText: string = content ?? "";
  let storedContent: string = content ?? "";
  let previewSvg: string | null = null;
  if (isChecklist(language)) {
    if (!blank) {
      const check = validateChecklist(content);
      if (!check.ok) return { ok: false, status: 400, error: check.error };
      storedContent = check.content;
      searchText = check.text;
    }
  } else if (isSheet(language)) {
    const check = validateSheet(content);
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    storedContent = check.content;
    searchText = check.text;
  } else if (isDiagram(language)) {
    const check = validateDiagram(content);
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    searchText = check.text;
    previewSvg = blank ? null : sanitizePreviewSvg(preview_svg);
  }
  if (!PRIVACIES.includes(privacy)) {
    return { ok: false, status: 400, error: "privacy must be public, group, or private" };
  }
  if (link_days !== undefined) {
    if (privacy !== "private") return { ok: false, status: 400, error: "Only a private paste can have a secret link" };
    if (!isLinkDays(link_days)) return { ok: false, status: 400, error: `link_${LINK_DAYS_ERROR}` };
  }

  if (privacy === "group") {
    if (!group_id) return { ok: false, status: 400, error: "group_id required for group privacy" };
    if (!(await isMember(group_id, me.id))) return { ok: false, status: 403, error: "You are not a member of that group" };
  }

  let collectionId: number | null = null;
  if (collection_id !== undefined && collection_id !== null) {
    const col = await getCollection(collection_id);
    if (!col) return { ok: false, status: 404, error: "Collection not found" };
    const fit = await canFileInCollection(
      col,
      { owner_id: me.id, privacy: privacy as Document["privacy"], group_id: privacy === "group" ? group_id ?? null : null },
      me.id
    );
    if (!fit.ok) return fit;
    collectionId = col.id;
  }

  const slug = await generateSlug();
  // Diagrams, checklists and sheets render in the browser; there's nothing to syntax-highlight.
  const highlighted_html = pasteKind(language) === "code" ? await highlightCode(storedContent, language) : null;

  const doc = await db.transaction(async () => {
    await db.prepare(
      `INSERT INTO documents (slug, title, content, language, highlighted_html, search_text, preview_svg, privacy, group_id, owner_id, collection_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(slug, title ?? "Untitled", storedContent, language, highlighted_html, searchText, previewSvg, privacy, privacy === "group" ? group_id : null, me.id, collectionId);
    const inserted = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(slug);
    if (isLinkDays(link_days)) await openLink(inserted!.id, link_days);
    return inserted;
  });
  await recordRevision(doc!.id, me.id);
  await recordActivity(me.id, doc!.id, "edit");
  return { ok: true, doc: doc! };
}

export type UpdateInput = {
  title?: string;
  content?: string;
  language?: string;
  privacy?: string;
  group_id?: number | null;
  expected_updated_at?: unknown;
  preview_svg?: unknown;
};

export async function updateDocument(
  me: AuthUser,
  slug: string,
  input: UpdateInput,
  opts: { separateRevision?: boolean } = {}
): Promise<{ ok: true; doc: Document } | WriteError> {
  const doc = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(slug);
  if (!doc) return { ok: false, status: 404, error: "Not found" };
  if (!(await canEditDoc(doc, me.id))) return { ok: false, status: 403, error: "Forbidden" };

  const { title, content, language, expected_updated_at, preview_svg } = input ?? {};
  let { privacy, group_id } = input ?? {};

  // Group members may edit the title and content, but only the owner decides who can see it.
  // The edit page sends the current privacy/group back unchanged, so only reject real changes.
  if (doc.owner_id !== me.id) {
    const privacyChanged = privacy !== undefined && privacy !== doc.privacy;
    const groupChanged = group_id !== undefined && group_id !== doc.group_id;
    if (privacyChanged || groupChanged) {
      return { ok: false, status: 403, error: "Only the owner can change who can see this paste" };
    }
    privacy = undefined;
    group_id = undefined;
  }

  // Optimistic concurrency: long-lived editors (e.g. the Mux panel) send the updated_at
  // they loaded, so an edit made elsewhere in the meantime isn't silently overwritten.
  if (expected_updated_at !== undefined && expected_updated_at !== null) {
    if (typeof expected_updated_at !== "number") {
      return { ok: false, status: 400, error: "expected_updated_at must be a number" };
    }
    if (expected_updated_at !== doc.updated_at) {
      return { ok: false, status: 409, error: "This paste was changed elsewhere", doc };
    }
  }

  const updates: string[] = [];
  const values: (string | number | null)[] = [];

  if (title !== undefined) { updates.push("title = ?"); values.push(title); }
  if (privacy !== undefined) {
    if (!PRIVACIES.includes(privacy)) return { ok: false, status: 400, error: "Invalid privacy" };
    updates.push("privacy = ?");
    values.push(privacy);
  }
  if (privacy !== undefined || group_id !== undefined) {
    // Only group pastes belong to a group: making a paste public/private detaches it,
    // otherwise it keeps showing up on the group's page.
    const nextPrivacy: string = privacy ?? doc.privacy;
    const nextGroup: number | null =
      nextPrivacy === "group" ? (group_id !== undefined ? group_id : doc.group_id) ?? null : null;
    if (nextPrivacy === "group") {
      if (!nextGroup) return { ok: false, status: 400, error: "group_id required for group privacy" };
      if (nextGroup !== doc.group_id && !(await isMember(nextGroup, me.id))) {
        return { ok: false, status: 403, error: "You are not a member of that group" };
      }
    }
    updates.push("group_id = ?");
    values.push(nextGroup);

    // A group collection only holds that group's pastes: moving the paste out of the group unfiles it.
    if (doc.collection_id) {
      const col = await getCollection(doc.collection_id);
      if (!col || !stillFits(col, { privacy: nextPrivacy as Document["privacy"], group_id: nextGroup })) {
        updates.push("collection_id = NULL");
      }
    }
  }

  if (content !== undefined || language !== undefined) {
    let newContent = content ?? doc.content;
    const newLang = language ?? doc.language;
    if (pasteKind(newLang) !== pasteKind(doc.language)) {
      return { ok: false, status: 400, error: "A paste can't be changed between code, diagram, checklist and sheet" };
    }
    if (content !== undefined && !content) return { ok: false, status: 400, error: "content is required" };
    let html: string | null;
    let searchText: string = newContent;
    if (isChecklist(newLang)) {
      const check = validateChecklist(newContent);
      if (!check.ok) return { ok: false, status: 400, error: check.error };
      html = null;
      newContent = check.content;
      searchText = check.text;
    } else if (isSheet(newLang)) {
      const check = validateSheet(newContent);
      if (!check.ok) return { ok: false, status: 400, error: check.error };
      html = null;
      newContent = check.content;
      searchText = check.text;
    } else if (isDiagram(newLang)) {
      const check = validateDiagram(newContent);
      if (!check.ok) return { ok: false, status: 400, error: check.error };
      html = null;
      searchText = check.text;
      if (content !== undefined) {
        updates.push("preview_svg = ?");
        values.push(sanitizePreviewSvg(preview_svg));
      }
    } else {
      html = await highlightCode(newContent, newLang);
    }
    if (content !== undefined) { updates.push("content = ?"); values.push(newContent); }
    if (language !== undefined) { updates.push("language = ?"); values.push(newLang); }
    updates.push("highlighted_html = ?");
    values.push(html);
    updates.push("search_text = ?");
    values.push(searchText);
  }

  if (updates.length === 0) return { ok: false, status: 400, error: "Nothing to update" };
  updates.push(`updated_at = ${NEXT_VERSION}`);

  const touchesHistory = title !== undefined || content !== undefined;
  if (touchesHistory) await ensureBaseline(doc);
  await db.transaction(async () => {
    await db.prepare(`UPDATE documents SET ${updates.join(", ")} WHERE slug = ?`).run(...values, slug);
    if (privacy !== undefined && privacy !== "private") await removeLink(doc.id);
  });
  if (touchesHistory) await recordRevision(doc.id, me.id, { fold: !opts.separateRevision });
  await recordActivity(me.id, doc.id, "edit");

  const updated = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(slug);
  return { ok: true, doc: updated! };
}

export type ChecklistChange = (items: ChecklistItem[]) => { ok: true; items: ChecklistItem[] } | { ok: false; error: string };

/**
 * Change a checklist's items in place (tick, untick, add) without a whole-paste edit. Works on
 * the latest content: if someone else saved in between, the change is re-applied to their
 * version rather than overwriting it. Allowed for whoever may tick items (canCheckDoc).
 */
export async function changeChecklist(
  me: AuthUser,
  slug: string,
  change: ChecklistChange
): Promise<{ ok: true; doc: Document; items: ChecklistItem[]; changed: boolean } | WriteError> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const doc = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(slug);
    if (!doc) return { ok: false, status: 404, error: "Not found" };
    if (!isChecklist(doc.language)) return { ok: false, status: 400, error: "This paste isn't a checklist" };
    if (!(await canCheckDoc(doc, me.id))) return { ok: false, status: 403, error: "Forbidden" };

    const current = parseChecklist(doc.content) ?? [];
    const r = change(current.map((i) => ({ ...i })));
    if (!r.ok) return { ok: false, status: 400, error: r.error };
    const check = validateChecklist(serializeChecklist(r.items));
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    if (check.content === doc.content) return { ok: true, doc, items: check.items, changed: false };

    await ensureBaseline(doc);
    const res = await db
      .prepare(`UPDATE documents SET content = ?, search_text = ?, updated_at = ${NEXT_VERSION} WHERE id = ? AND updated_at = ?`)
      .run(check.content, check.text, doc.id, doc.updated_at);
    if (res.changes === 0) continue; // saved elsewhere in the meantime: re-apply to the new version
    await recordRevision(doc.id, me.id);
    await recordActivity(me.id, doc.id, "edit");

    const updated = await db.query<Document, [number]>("SELECT * FROM documents WHERE id = ?").get(doc.id);
    return { ok: true, doc: updated!, items: check.items, changed: true };
  }
  return { ok: false, status: 409, error: "This checklist keeps changing; try again" };
}

export type SheetChange = (sheet: Workbook) => { ok: true; sheet: Workbook } | { ok: false; status?: 400 | 409; error: string };

/**
 * Change a sheet's cells without a whole-paste edit (inline cell edits, MCP set_cells/append_rows).
 * Like changeChecklist it works on the latest content with a compare-and-swap on updated_at, so a
 * save elsewhere in between gets the change re-applied rather than overwritten. The REST route
 * makes `change` return 409 when a cell no longer holds what the client last saw.
 * Allowed for whoever may edit the paste.
 */
export async function changeSheet(
  me: AuthUser,
  slug: string,
  change: SheetChange
): Promise<{ ok: true; doc: Document; sheet: Workbook; changed: boolean } | WriteError> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const doc = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(slug);
    if (!doc) return { ok: false, status: 404, error: "Not found" };
    if (!isSheet(doc.language)) return { ok: false, status: 400, error: "This paste isn't a sheet" };
    if (!(await canEditDoc(doc, me.id))) return { ok: false, status: 403, error: "Forbidden" };

    const current = parseSheet(doc.content) ?? workbookOf({ header: false, rows: [[""]] });
    const r = change({ sheets: current.sheets.map((t) => ({ ...t, rows: t.rows.map((row) => [...row]) })) });
    if (!r.ok) return { ok: false, status: r.status ?? 400, error: r.error, doc: r.status === 409 ? doc : undefined };
    const check = checkSheet(r.sheet);
    if (!check.ok) return { ok: false, status: 400, error: check.error };
    if (check.content === doc.content) return { ok: true, doc, sheet: check.sheet, changed: false };

    await ensureBaseline(doc);
    const res = await db
      .prepare(`UPDATE documents SET content = ?, search_text = ?, updated_at = ${NEXT_VERSION} WHERE id = ? AND updated_at = ?`)
      .run(check.content, check.text, doc.id, doc.updated_at);
    if (res.changes === 0) continue; // saved elsewhere in the meantime: re-apply to the new version
    await recordRevision(doc.id, me.id);
    await recordActivity(me.id, doc.id, "edit");

    const updated = await db.query<Document, [number]>("SELECT * FROM documents WHERE id = ?").get(doc.id);
    return { ok: true, doc: updated!, sheet: check.sheet, changed: true };
  }
  return { ok: false, status: 409, error: "This sheet keeps changing; try again" };
}

/** Sets cells of one tab (0-based index), growing it as needed. */
export function setCells(changes: CellChange[], tab = 0): SheetChange {
  return (wb) => {
    if (!wb.sheets[tab]) return { ok: false, status: 400, error: "That tab doesn't exist" };
    return { ok: true, sheet: withTabRows(wb, tab, applyCellChanges(wb.sheets[tab].rows, changes)) };
  };
}

/** The workbook with one tab's rows replaced. */
export function withTabRows(wb: Workbook, tab: number, rows: string[][]): Workbook {
  return { sheets: wb.sheets.map((t, i) => (i === tab ? { ...t, rows } : t)) };
}
