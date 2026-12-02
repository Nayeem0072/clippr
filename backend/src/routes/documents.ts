import { Hono } from "hono";
import { db } from "../db/client.js";
import { requireAuth } from "../middleware/auth.js";
import { optionalAuth } from "../middleware/optionalAuth.js";
import { generateSlug } from "../lib/slug.js";
import { highlightCode } from "../lib/highlight.js";
import { canCheckDoc, canEditDoc, canViewDoc } from "../lib/docAccess.js";
import { canFileInCollection, canViewCollection, getCollection, stillFits } from "../lib/collections.js";
import { isDiagram, sanitizePreviewSvg, validateDiagram } from "../lib/diagram.js";
import { isChecklist, parseChecklist, serializeChecklist, validateChecklist } from "../lib/checklist.js";
import type { Variables, AuthUser, Document } from "../types/index.js";

type Vars = Variables & { user: AuthUser | null };

/** Internal columns never sent to clients (search_text is derived; preview_svg is only for OG images). */
function publicDoc<T extends Document>(doc: T): Omit<T, "search_text" | "preview_svg"> {
  const { search_text: _s, preview_svg: _p, ...rest } = doc;
  return rest;
}
/** A paste's kind can't change after creation: a diagram stays a diagram, a checklist a checklist. */
function pasteKind(language: string): "diagram" | "checklist" | "code" {
  return isDiagram(language) ? "diagram" : isChecklist(language) ? "checklist" : "code";
}

const app = new Hono<{ Variables: Vars }>();

/** The GET response for a paste the viewer may see: owner, what they may do, and its collection. */
async function docResponse(doc: Document, meId: number | null) {
  const owner = await db.query<{ handle: string; display_name: string | null }, [number]>(
    "SELECT handle, display_name FROM users WHERE id = ?"
  ).get(doc.owner_id);

  const can_edit = await canEditDoc(doc, meId);
  const can_check = isChecklist(doc.language) && can_edit;

  // Only people who can open the collection learn which one the paste is in.
  let collection: { id: number; name: string; group_id: number | null } | null = null;
  const col = doc.collection_id ? await getCollection(doc.collection_id) : null;
  if (col && (await canViewCollection(col, meId))) {
    collection = { id: col.id, name: col.name, group_id: col.group_id };
  }
  const { collection_id: _cid, ...rest } = publicDoc(doc);
  return { doc: { ...rest, collection_id: collection ? collection.id : null, owner, can_edit, can_check, collection } };
}

/**
 * `updated_at` doubles as the paste's version (409 checks, /latest polling). It has 1-second
 * resolution, so every write moves it forward at least one second; two saves in the same second
 * would otherwise look like no change.
 */
const NEXT_VERSION = "MAX(unixepoch(), updated_at + 1)";

/** A heartbeat older than this (seconds) no longer counts as "editing". */
export const EDITING_WINDOW_S = 20;

// POST /api/documents
app.post("/", requireAuth, async (c) => {
  const me = c.var.user!;
  const body = await c.req.json();
  const { title, content, language = "plaintext", privacy = "public", group_id, preview_svg, collection_id } = body ?? {};

  if (!content) return c.json({ error: "content is required" }, 400);
  let searchText: string = content;
  let storedContent: string = content;
  let previewSvg: string | null = null;
  if (isChecklist(language)) {
    const check = validateChecklist(content);
    if (!check.ok) return c.json({ error: check.error }, 400);
    storedContent = check.content;
    searchText = check.text;
  } else if (isDiagram(language)) {
    const check = validateDiagram(content);
    if (!check.ok) return c.json({ error: check.error }, 400);
    searchText = check.text;
    previewSvg = sanitizePreviewSvg(preview_svg);
  }
  if (!["public", "group", "private"].includes(privacy)) {
    return c.json({ error: "privacy must be public, group, or private" }, 400);
  }

  if (privacy === "group") {
    if (!group_id) return c.json({ error: "group_id required for group privacy" }, 400);
    const member = await db
      .query<{ user_id: number }, [number, number]>(
        "SELECT user_id FROM group_members WHERE group_id = ? AND user_id = ?"
      )
      .get(group_id, me.id);
    if (!member) return c.json({ error: "You are not a member of that group" }, 403);
  }

  let collectionId: number | null = null;
  if (collection_id !== undefined && collection_id !== null) {
    const col = await getCollection(collection_id);
    if (!col) return c.json({ error: "Collection not found" }, 404);
    const fit = await canFileInCollection(
      col,
      { owner_id: me.id, privacy, group_id: privacy === "group" ? group_id : null },
      me.id
    );
    if (!fit.ok) return c.json({ error: fit.error }, fit.status);
    collectionId = col.id;
  }

  const slug = await generateSlug();
  // Diagrams and checklists render in the browser; there's nothing to syntax-highlight.
  const highlighted_html = pasteKind(language) === "code" ? await highlightCode(content, language) : null;

  await db.prepare(
    `INSERT INTO documents (slug, title, content, language, highlighted_html, search_text, preview_svg, privacy, group_id, owner_id, collection_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(slug, title ?? "Untitled", storedContent, language, highlighted_html, searchText, previewSvg, privacy, privacy === "group" ? group_id : null, me.id, collectionId);

  return c.json({ slug, title: title ?? "Untitled", language, privacy, collection_id: collectionId, created_at: Math.floor(Date.now() / 1000) }, 201);
});

// GET /api/documents — list own docs
app.get("/", requireAuth, async (c) => {
  const me = c.var.user!;
  const page = Number(c.req.query("page") ?? 1);
  const limit = Math.min(Number(c.req.query("limit") ?? 20), 100);
  const offset = (page - 1) * limit;

  const docs = await db
    .query<
      { slug: string; title: string; language: string; privacy: string; group_id: number | null; created_at: number; updated_at: number },
      [number, number, number]
    >(
      "SELECT slug, title, language, privacy, group_id, created_at, updated_at FROM documents WHERE owner_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?"
    )
    .all(me.id, limit, offset);

  const total = (await db.query<{ cnt: number }, [number]>(
    "SELECT COUNT(*) as cnt FROM documents WHERE owner_id = ?"
  ).get(me.id))!.cnt;

  return c.json({ docs, page, limit, total, has_more: offset + docs.length < total });
});

// GET /api/documents/:slug
app.get("/:slug", optionalAuth, async (c) => {
  const { slug } = c.req.param();
  const me = c.var.user;

  const doc = await db.query<Document, [string]>(
    "SELECT * FROM documents WHERE slug = ?"
  ).get(slug);

  if (!doc) return c.json({ error: "Not found" }, 404);

  if (!await canViewDoc(doc, me?.id ?? null)) {
    return c.json({ error: "Forbidden" }, 403);
  }

  if (doc.privacy === "public") {
    await db.prepare("UPDATE documents SET view_count = view_count + 1 WHERE id = ?").run(doc.id);
    await db.prepare("INSERT INTO document_views (doc_id) VALUES (?)").run(doc.id);
  }

  return c.json(await docResponse(doc, me?.id ?? null));
});

// GET /api/documents/:slug/latest?since=<updated_at> — cheap poll for open views. Returns the
// paste only if it changed since `since`, plus who is editing it right now (not the caller).
// Never counts a view, unlike GET /:slug, so pages can poll it.
app.get("/:slug/latest", optionalAuth, async (c) => {
  const { slug } = c.req.param();
  const me = c.var.user;
  const doc = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(slug);
  if (!doc) return c.json({ error: "Not found" }, 404);
  if (!(await canViewDoc(doc, me?.id ?? null))) return c.json({ error: "Forbidden" }, 403);

  const editors = await db
    .query<{ handle: string; display_name: string | null }, [number, number, number]>(
      `SELECT u.handle, u.display_name FROM document_editors e JOIN users u ON u.id = e.user_id
        WHERE e.doc_id = ? AND e.user_id != ? AND e.last_seen >= unixepoch() - ?
        ORDER BY e.last_seen DESC`
    )
    .all(doc.id, me?.id ?? 0, EDITING_WINDOW_S);

  const since = Number(c.req.query("since"));
  if (Number.isFinite(since) && since === doc.updated_at) return c.json({ changed: false, editors });
  return c.json({ changed: true, ...(await docResponse(doc, me?.id ?? null)), editors });
});

// POST /api/documents/:slug/editing — heartbeat from an open editor ("I'm editing this").
app.post("/:slug/editing", requireAuth, async (c) => {
  const me = c.var.user!;
  const { slug } = c.req.param();
  const doc = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(slug);
  if (!doc) return c.json({ error: "Not found" }, 404);
  if (!(await canEditDoc(doc, me.id))) return c.json({ error: "Forbidden" }, 403);

  await db
    .prepare(
      `INSERT INTO document_editors (doc_id, user_id, last_seen) VALUES (?, ?, unixepoch())
       ON CONFLICT (doc_id, user_id) DO UPDATE SET last_seen = unixepoch()`
    )
    .run(doc.id, me.id);
  // Editors that closed without saying so: keep the table small.
  await db.prepare("DELETE FROM document_editors WHERE doc_id = ? AND last_seen < unixepoch() - 3600").run(doc.id);
  return c.json({ ok: true });
});

// DELETE /api/documents/:slug/editing — the editor closed (saved, cancelled, or left the page).
app.delete("/:slug/editing", requireAuth, async (c) => {
  const me = c.var.user!;
  const { slug } = c.req.param();
  await db
    .prepare("DELETE FROM document_editors WHERE user_id = ? AND doc_id = (SELECT id FROM documents WHERE slug = ?)")
    .run(me.id, slug);
  return c.json({ ok: true });
});

// PATCH /api/documents/:slug
app.patch("/:slug", requireAuth, async (c) => {
  const me = c.var.user!;
  const { slug } = c.req.param();

  const doc = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(slug);
  if (!doc) return c.json({ error: "Not found" }, 404);
  if (!(await canEditDoc(doc, me.id))) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json();
  const { title, content, language, expected_updated_at, preview_svg } = body ?? {};
  let { privacy, group_id } = body ?? {};

  // Group members may edit the title and content, but only the owner decides who can see it.
  // The edit page sends the current privacy/group back unchanged, so only reject real changes.
  if (doc.owner_id !== me.id) {
    const privacyChanged = privacy !== undefined && privacy !== doc.privacy;
    const groupChanged = group_id !== undefined && group_id !== doc.group_id;
    if (privacyChanged || groupChanged) {
      return c.json({ error: "Only the owner can change who can see this paste" }, 403);
    }
    privacy = undefined;
    group_id = undefined;
  }

  // Optimistic concurrency: long-lived editors (e.g. the Mux panel) send the updated_at
  // they loaded, so an edit made elsewhere in the meantime isn't silently overwritten.
  if (expected_updated_at !== undefined && expected_updated_at !== null) {
    if (typeof expected_updated_at !== "number") {
      return c.json({ error: "expected_updated_at must be a number" }, 400);
    }
    if (expected_updated_at !== doc.updated_at) {
      return c.json({ error: "This paste was changed elsewhere", doc: publicDoc(doc) }, 409);
    }
  }

  const updates: string[] = [];
  const values: (string | number | null)[] = [];

  if (title !== undefined) { updates.push("title = ?"); values.push(title); }
  if (privacy !== undefined) {
    if (!["public", "group", "private"].includes(privacy)) return c.json({ error: "Invalid privacy" }, 400);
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
      if (!nextGroup) return c.json({ error: "group_id required for group privacy" }, 400);
      if (nextGroup !== doc.group_id) {
        const member = await db
          .query<{ user_id: number }, [number, number]>(
            "SELECT user_id FROM group_members WHERE group_id = ? AND user_id = ?"
          )
          .get(nextGroup, me.id);
        if (!member) return c.json({ error: "You are not a member of that group" }, 403);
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
      return c.json({ error: "A paste can't be changed between code, diagram and checklist" }, 400);
    }
    if (content !== undefined && !content) return c.json({ error: "content is required" }, 400);
    let html: string | null;
    let searchText: string = newContent;
    if (isChecklist(newLang)) {
      const check = validateChecklist(newContent);
      if (!check.ok) return c.json({ error: check.error }, 400);
      html = null;
      newContent = check.content;
      searchText = check.text;
    } else if (isDiagram(newLang)) {
      const check = validateDiagram(newContent);
      if (!check.ok) return c.json({ error: check.error }, 400);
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

  if (updates.length === 0) return c.json({ error: "Nothing to update" }, 400);
  updates.push(`updated_at = ${NEXT_VERSION}`);

  await db.prepare(`UPDATE documents SET ${updates.join(", ")} WHERE slug = ?`).run(...values, slug);

  const updated = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(slug);
  return c.json({ doc: publicDoc(updated!) });
});

// POST /api/documents/:slug/check — tick or untick one checklist item, without editing.
// Changes only that item, so people ticking different items don't overwrite each other.
app.post("/:slug/check", requireAuth, async (c) => {
  const me = c.var.user!;
  const { slug } = c.req.param();

  const doc = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(slug);
  if (!doc) return c.json({ error: "Not found" }, 404);
  if (!isChecklist(doc.language)) return c.json({ error: "This paste isn't a checklist" }, 400);
  if (!(await canCheckDoc(doc, me.id))) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json().catch(() => null);
  const { index, checked, text } = body ?? {};
  if (!Number.isInteger(index) || index < 0 || typeof checked !== "boolean" || typeof text !== "string") {
    return c.json({ error: "index, checked and text are required" }, 400);
  }

  const items = parseChecklist(doc.content) ?? [];
  // The item moved or changed: the list was edited elsewhere, so the client should reload.
  if (items[index]?.text !== text) {
    return c.json({ error: "This checklist was changed elsewhere", doc: publicDoc(doc) }, 409);
  }

  if (items[index].checked !== checked) {
    items[index] = { ...items[index], checked };
    await db
      .prepare(`UPDATE documents SET content = ?, updated_at = ${NEXT_VERSION} WHERE id = ?`)
      .run(serializeChecklist(items), doc.id);
  }

  const updated = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(slug);
  return c.json({ doc: { ...publicDoc(updated!), can_check: true } });
});

// PUT /api/documents/:slug/collection { collection_id: number | null } — move a paste into a
// collection (or out of one). Owner only. Doesn't bump updated_at: filing isn't an edit, and open
// editors (Mux) would otherwise see a false conflict.
app.put("/:slug/collection", requireAuth, async (c) => {
  const me = c.var.user!;
  const { slug } = c.req.param();

  const doc = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(slug);
  if (!doc) return c.json({ error: "Not found" }, 404);
  if (doc.owner_id !== me.id) return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json().catch(() => null);
  if (!body || !("collection_id" in body)) return c.json({ error: "collection_id is required" }, 400);

  let collection: { id: number; name: string; group_id: number | null } | null = null;
  if (body.collection_id !== null) {
    const col = await getCollection(body.collection_id);
    if (!col || !(await canViewCollection(col, me.id))) return c.json({ error: "Collection not found" }, 404);
    const fit = await canFileInCollection(col, doc, me.id);
    if (!fit.ok) return c.json({ error: fit.error }, fit.status);
    collection = { id: col.id, name: col.name, group_id: col.group_id };
  }

  await db.prepare("UPDATE documents SET collection_id = ? WHERE id = ?").run(collection?.id ?? null, doc.id);
  return c.json({ collection_id: collection?.id ?? null, collection });
});

// DELETE /api/documents/:slug
app.delete("/:slug", requireAuth, async (c) => {
  const me = c.var.user!;
  const { slug } = c.req.param();

  const doc = await db.query<{ id: number; owner_id: number }, [string]>(
    "SELECT id, owner_id FROM documents WHERE slug = ?"
  ).get(slug);
  if (!doc) return c.json({ error: "Not found" }, 404);
  if (doc.owner_id !== me.id) return c.json({ error: "Forbidden" }, 403);

  await db.prepare("DELETE FROM documents WHERE slug = ?").run(slug);
  return c.json({ ok: true });
});

// POST /api/documents/:slug/shares
app.post("/:slug/shares", requireAuth, async (c) => {
  const me = c.var.user!;
  const { slug } = c.req.param();

  const doc = await db.query<{ id: number; owner_id: number }, [string]>(
    "SELECT id, owner_id FROM documents WHERE slug = ?"
  ).get(slug);
  if (!doc) return c.json({ error: "Not found" }, 404);
  if (doc.owner_id !== me.id) return c.json({ error: "Forbidden" }, 403);

  const body = c.req.raw.body ? c.req.json() : Promise.resolve({});
  return body.then(async (b: any) => {
    const { handle_or_email } = b ?? {};
    if (!handle_or_email) return c.json({ error: "handle_or_email is required" }, 400);

    const target = await db
      .query<{ id: number; handle: string; display_name: string | null }, [string, string]>(
        "SELECT id, handle, display_name FROM users WHERE handle = ? OR email = ? LIMIT 1"
      )
      .get(handle_or_email, handle_or_email);
    if (!target) return c.json({ error: "User not found" }, 404);
    if (target.id === me.id) return c.json({ error: "Cannot share with yourself" }, 400);

    await db.prepare(
      "INSERT OR IGNORE INTO document_shares (doc_id, user_id, shared_by) VALUES (?, ?, ?)"
    ).run(doc.id, target.id, me.id);

    return c.json({ shared_with: target });
  });
});

// GET /api/documents/:slug/shares
app.get("/:slug/shares", requireAuth, async (c) => {
  const me = c.var.user!;
  const { slug } = c.req.param();

  const doc = await db.query<{ id: number; owner_id: number }, [string]>(
    "SELECT id, owner_id FROM documents WHERE slug = ?"
  ).get(slug);
  if (!doc) return c.json({ error: "Not found" }, 404);
  if (doc.owner_id !== me.id) return c.json({ error: "Forbidden" }, 403);

  const shares = await db
    .query<
      { id: number; handle: string; display_name: string | null; shared_at: number },
      [number]
    >(
      `SELECT u.id, u.handle, u.display_name, ds.created_at as shared_at
       FROM document_shares ds JOIN users u ON ds.user_id = u.id
       WHERE ds.doc_id = ?`
    )
    .all(doc.id);

  return c.json({ shares });
});

// DELETE /api/documents/:slug/shares/:userId
app.delete("/:slug/shares/:userId", requireAuth, async (c) => {
  const me = c.var.user!;
  const { slug, userId } = c.req.param();

  const doc = await db.query<{ id: number; owner_id: number }, [string]>(
    "SELECT id, owner_id FROM documents WHERE slug = ?"
  ).get(slug);
  if (!doc) return c.json({ error: "Not found" }, 404);
  if (doc.owner_id !== me.id) return c.json({ error: "Forbidden" }, 403);

  await db.prepare("DELETE FROM document_shares WHERE doc_id = ? AND user_id = ?").run(doc.id, Number(userId));
  return c.json({ ok: true });
});

export default app;
