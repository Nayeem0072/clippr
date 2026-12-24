import { Hono } from "hono";
import { db } from "../db/client.js";
import { requireAuth } from "../middleware/auth.js";
import { optionalAuth } from "../middleware/optionalAuth.js";
import { shareDoc } from "../lib/sharing.js";
import { canCheckDoc, canEditDoc, canViewDoc } from "../lib/docAccess.js";
import { canFileInCollection, canViewCollection, getCollection } from "../lib/collections.js";
import { isChecklist, parseChecklist, serializeChecklist } from "../lib/checklist.js";
import { NEXT_VERSION, changeSheet, createDocument, publicDoc, updateDocument, withTabRows } from "../lib/documentWrites.js";
import { MAX_SHEET_TABS, SHEET_MAX_COLS, SHEET_MAX_ROWS, applyCellChanges, type CellChange } from "../lib/sheet.js";
import { diffVersions, ensureBaseline, getRevision, listRevisions, previousRevision, recordRevision } from "../lib/revisions.js";
import { addComment, commentPermissions, isAnswered, listComments } from "../lib/comments.js";
import { LINK_DAYS_ERROR, getLink, isLinkDays, listRequests, openLink, removeLink } from "../lib/secretLinks.js";
import { recordActivity } from "../lib/focus.js";
import { markLibraryRead } from "../lib/library.js";
import { pageParams, pagedQuery, slicePage } from "../lib/pagination.js";
import type { Variables, AuthUser, Document } from "../types/index.js";

type Vars = Variables & { user: AuthUser | null };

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
  // The secret link is the owner's: nobody else is told the paste has one.
  const link = doc.owner_id === meId ? await getLink(doc.id) : null;
  const { collection_id: _cid, ...rest } = publicDoc(doc);
  return { doc: { ...rest, collection_id: collection ? collection.id : null, owner, can_edit, can_check, collection, link } };
}

/** A heartbeat older than this (seconds) no longer counts as "editing". */
export const EDITING_WINDOW_S = 20;

// POST /api/documents
app.post("/", requireAuth, async (c) => {
  const body = await c.req.json().catch(() => null);
  const r = await createDocument(c.var.user!, body ?? {});
  if (!r.ok) return c.json({ error: r.error }, r.status);
  const { slug, title, language, privacy, collection_id, created_at } = r.doc;
  return c.json({ slug, title, language, privacy, collection_id: collection_id ?? null, created_at }, 201);
});

// GET /api/documents?page&limit&sort=created|updated&q= — list own docs.
// sort defaults to created (newest first); q filters by title or language.
app.get("/", requireAuth, async (c) => {
  const me = c.var.user!;
  const { page, limit, offset } = pageParams((k) => c.req.query(k), { defaultLimit: 20, maxLimit: 100 });
  const order = c.req.query("sort") === "updated" ? "updated_at DESC, id DESC" : "created_at DESC, id DESC";
  const q = (c.req.query("q") ?? "").trim();
  const filter = q ? `%${q.replace(/[\\%_]/g, (m) => "\\" + m)}%` : null;
  const where = "owner_id = ? AND (? IS NULL OR title LIKE ? ESCAPE '\\' OR language LIKE ? ESCAPE '\\')";

  const docs = await db
    .query<
      { slug: string; title: string; language: string; privacy: string; group_id: number | null; created_at: number; updated_at: number },
      [number, string | null, string | null, string | null, number, number]
    >(
      `SELECT slug, title, language, privacy, group_id, created_at, updated_at FROM documents WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`
    )
    .all(me.id, filter, filter, filter, limit, offset);

  const total = (await db.query<{ cnt: number }, [number, string | null, string | null, string | null]>(
    `SELECT COUNT(*) as cnt FROM documents WHERE ${where}`
  ).get(me.id, filter, filter, filter))!.cnt;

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

  // ?count_view=0: load without counting a view (Mux panes, which report one with POST /:slug/seen
  // only when the user actually interacts with the pane).
  if (c.req.query("count_view") !== "0") {
    if (doc.privacy === "public") {
      await db.prepare("UPDATE documents SET view_count = view_count + 1 WHERE id = ?").run(doc.id);
      await db.prepare("INSERT INTO document_views (doc_id) VALUES (?)").run(doc.id);
    }
    // For the viewer's focus list. /latest (polled by open pages) deliberately doesn't do this.
    if (me) {
      await recordActivity(me.id, doc.id, "view");
      await markLibraryRead(me.id, doc.id); // opening a paste someone sent or shared with you reads it (Library)
    }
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

// POST /api/documents/:slug/seen — "I looked at this": a view for the caller's focus list, without
// loading the paste. Sent by Mux panes on the first interaction (they load with ?count_view=0).
// Repeats within 30 minutes fold into one (recordActivity). Doesn't touch public view counts.
app.post("/:slug/seen", requireAuth, async (c) => {
  const me = c.var.user!;
  const doc = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(c.req.param("slug"));
  if (!doc) return c.json({ error: "Not found" }, 404);
  if (!(await canViewDoc(doc, me.id))) return c.json({ error: "Forbidden" }, 403);
  await recordActivity(me.id, doc.id, "view");
  await markLibraryRead(me.id, doc.id);
  return c.json({ ok: true });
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
  const body = await c.req.json().catch(() => null);
  const r = await updateDocument(c.var.user!, c.req.param("slug"), body ?? {});
  if (!r.ok) return c.json(r.doc ? { error: r.error, doc: publicDoc(r.doc) } : { error: r.error }, r.status);
  return c.json({ doc: publicDoc(r.doc) });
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
    await ensureBaseline(doc);
    await db
      .prepare(`UPDATE documents SET content = ?, updated_at = ${NEXT_VERSION} WHERE id = ?`)
      .run(serializeChecklist(items), doc.id);
    await recordRevision(doc.id, me.id);
    await recordActivity(me.id, doc.id, "edit");
  }

  const updated = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(slug);
  return c.json({ doc: { ...publicDoc(updated!), can_check: true } });
});

// POST /api/documents/:slug/cells — change sheet cells without editing the whole paste.
// Body: { changes: [{ row, col, value, prev }] } (0-based). `prev` is what the client last saw in
// that cell: if the cell holds something else now, someone changed it meanwhile → 409 with the
// latest doc, so a stale tab can't overwrite a teammate. Writing past the edge grows the sheet.
// Optional `sheet` = 0-based tab (default 0) and `sheet_name` = the name the client saw there: if
// that tab was renamed, moved or deleted meanwhile → 409, so changes never land in the wrong tab.
app.post("/:slug/cells", requireAuth, async (c) => {
  const body = await c.req.json().catch(() => null);
  const raw = body?.changes;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 5000) {
    return c.json({ error: "changes must be a non-empty list" }, 400);
  }
  const tab = body?.sheet ?? 0;
  const tabName = body?.sheet_name;
  if (!Number.isInteger(tab) || tab < 0 || tab >= MAX_SHEET_TABS || (tabName !== undefined && typeof tabName !== "string")) {
    return c.json({ error: "sheet must be a tab number and sheet_name text" }, 400);
  }
  const changes: (CellChange & { prev: string })[] = [];
  for (const ch of raw) {
    const { row, col, value, prev } = ch ?? {};
    if (
      !Number.isInteger(row) || row < 0 || row >= SHEET_MAX_ROWS ||
      !Number.isInteger(col) || col < 0 || col >= SHEET_MAX_COLS ||
      typeof value !== "string" || typeof prev !== "string"
    ) {
      return c.json({ error: "Each change needs row, col, value and prev" }, 400);
    }
    changes.push({ row, col, value, prev });
  }

  const r = await changeSheet(c.var.user!, c.req.param("slug"), (wb) => {
    const sheet = wb.sheets[tab];
    if (tabName !== undefined && sheet?.name !== tabName) {
      return { ok: false, status: 409, error: "This sheet's tabs were changed elsewhere" };
    }
    if (!sheet) return { ok: false, status: 400, error: "That tab doesn't exist" };
    for (const ch of changes) {
      if ((sheet.rows[ch.row]?.[ch.col] ?? "") !== ch.prev) {
        return { ok: false, status: 409, error: "This sheet was changed elsewhere" };
      }
    }
    return { ok: true, sheet: withTabRows(wb, tab, applyCellChanges(sheet.rows, changes)) };
  });
  if (!r.ok) return c.json(r.doc ? { error: r.error, doc: publicDoc(r.doc) } : { error: r.error }, r.status);
  return c.json({ doc: publicDoc(r.doc) });
});

// GET /api/documents/:slug/revisions — version history, newest first (anyone who can view it).
app.get("/:slug/revisions", optionalAuth, async (c) => {
  const me = c.var.user;
  const doc = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(c.req.param("slug"));
  if (!doc) return c.json({ error: "Not found" }, 404);
  if (!(await canViewDoc(doc, me?.id ?? null))) return c.json({ error: "Forbidden" }, 403);
  const p = pageParams((k) => c.req.query(k), { defaultLimit: 50, maxLimit: 100 });
  const { items: page, meta } = slicePage(await listRevisions(doc.id), p);
  const revisions = page.map((r) => ({
    version: r.version,
    title: r.title,
    created_at: r.created_at,
    size: r.size,
    editor: r.editor_handle ? { handle: r.editor_handle, display_name: r.editor_name } : null,
    current: r.version === doc.updated_at,
  }));
  return c.json({ revisions, current_version: doc.updated_at, can_restore: await canEditDoc(doc, me?.id ?? null), ...meta });
});

// GET /api/documents/:slug/revisions/:version[?against=<version>] — one version's content and a
// line diff from `against` (default: the version before it) to it.
app.get("/:slug/revisions/:version", optionalAuth, async (c) => {
  const me = c.var.user;
  const doc = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(c.req.param("slug"));
  if (!doc) return c.json({ error: "Not found" }, 404);
  if (!(await canViewDoc(doc, me?.id ?? null))) return c.json({ error: "Forbidden" }, 403);
  const version = Number(c.req.param("version"));
  const rev = Number.isInteger(version) ? await getRevision(doc.id, version) : null;
  if (!rev) return c.json({ error: "Version not found" }, 404);

  const againstRaw = c.req.query("against");
  let base;
  if (againstRaw !== undefined) {
    const against = Number(againstRaw);
    base = Number.isInteger(against) ? await getRevision(doc.id, against) : null;
    if (!base) return c.json({ error: "Version to compare against not found" }, 404);
  } else {
    base = await previousRevision(doc.id, rev.version);
  }
  return c.json({
    revision: { version: rev.version, title: rev.title, content: rev.content, language: rev.language, created_at: rev.created_at },
    against: base ? base.version : null,
    diff: diffVersions(base, rev),
  });
});

// POST /api/documents/:slug/revisions/:version/restore { expected_updated_at? } — make an old
// version current again (as a new version, so the restore itself can be undone). Editors only;
// it goes through updateDocument, so the same rules and 409 check apply.
app.post("/:slug/revisions/:version/restore", requireAuth, async (c) => {
  const me = c.var.user!;
  const slug = c.req.param("slug");
  const doc = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(slug);
  if (!doc) return c.json({ error: "Not found" }, 404);
  if (!(await canViewDoc(doc, me.id))) return c.json({ error: "Forbidden" }, 403);
  const version = Number(c.req.param("version"));
  const rev = Number.isInteger(version) ? await getRevision(doc.id, version) : null;
  if (!rev) return c.json({ error: "Version not found" }, 404);
  const body = await c.req.json().catch(() => ({}));
  const r = await updateDocument(me, slug, { title: rev.title, content: rev.content, expected_updated_at: body?.expected_updated_at }, { separateRevision: true });
  if (!r.ok) return c.json(r.doc ? { error: r.error, doc: publicDoc(r.doc) } : { error: r.error }, r.status);
  return c.json({ doc: publicDoc(r.doc) });
});

// GET /api/documents/:slug/comments?page=&limit= — threads, oldest first, plus what the viewer may
// do. Pages count threads (top-level comments); each page carries its threads' replies, `total` is
// the number of threads and `comment_count` the number of comments.
app.get("/:slug/comments", optionalAuth, async (c) => {
  const me = c.var.user;
  const doc = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(c.req.param("slug"));
  if (!doc) return c.json({ error: "Not found" }, 404);
  if (!(await canViewDoc(doc, me?.id ?? null))) return c.json({ error: "Forbidden" }, 403);
  const all = await listComments(doc.id);
  const p = pageParams((k) => c.req.query(k), { defaultLimit: 30, maxLimit: 100 });
  const { items: threads, meta } = slicePage(all.filter((x) => x.parent_id === null), p);
  const onPage = new Set(threads.map((t) => t.id));
  const comments = all.filter((x) => onPage.has(x.parent_id ?? x.id)).map((x) => commentJson(x, all));
  return c.json({ comments, comment_count: all.length, ...meta, ...(await commentPermissions(doc, me?.id ?? null)) });
});

// POST /api/documents/:slug/comments { body, parent_id? }
app.post("/:slug/comments", requireAuth, async (c) => {
  const me = c.var.user!;
  const doc = await db.query<Document, [string]>("SELECT * FROM documents WHERE slug = ?").get(c.req.param("slug"));
  if (!doc) return c.json({ error: "Not found" }, 404);
  const body = await c.req.json().catch(() => null);
  const r = await addComment(me, doc, { body: body?.body, parent_id: body?.parent_id });
  if (!r.ok) return c.json({ error: r.error }, r.status);
  return c.json({ comment: commentJson(r.comment, [r.comment]) }, 201);
});

function commentJson(x: Awaited<ReturnType<typeof listComments>>[number], all: Awaited<ReturnType<typeof listComments>>) {
  return {
    id: x.id,
    parent_id: x.parent_id,
    body: x.body,
    via: x.via,
    mentions_claude: !!x.mentions_claude,
    author: { id: x.author_id, handle: x.author_handle, display_name: x.author_name },
    created_at: x.created_at,
    edited_at: x.edited_at,
    /** @claude requests: Claude has replied after it in the thread. */
    answered: x.mentions_claude ? isAnswered(x, all) : false,
  };
}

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

    const r = await shareDoc(me, doc, String(handle_or_email));
    if (!r.ok) return c.json({ error: r.error }, r.status);
    const target = r.recipient;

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

  const p = pageParams((k) => c.req.query(k), { defaultLimit: 50, maxLimit: 100 });
  const { items: shares, meta } = await pagedQuery<{ id: number; handle: string; display_name: string | null; shared_at: number }>(
    `SELECT u.id, u.handle, u.display_name, ds.created_at as shared_at
     FROM document_shares ds JOIN users u ON ds.user_id = u.id
     WHERE ds.doc_id = ?
     ORDER BY ds.created_at DESC, u.id`,
    [doc.id],
    p
  );

  return c.json({ shares, ...meta });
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

/** The caller's own paste, or the error to answer with. */
async function ownDoc(slug: string, meId: number) {
  const doc = await db
    .query<Pick<Document, "id" | "owner_id" | "privacy">, [string]>("SELECT id, owner_id, privacy FROM documents WHERE slug = ?")
    .get(slug);
  if (!doc) return { error: "Not found", status: 404 as const };
  if (doc.owner_id !== meId) return { error: "Forbidden", status: 403 as const };
  return { doc };
}

// PUT /api/documents/:slug/link { days } — open the secret link for `days` from now (creates it if there is none).
app.put("/:slug/link", requireAuth, async (c) => {
  const own = await ownDoc(c.req.param("slug"), c.var.user!.id);
  if (!own.doc) return c.json({ error: own.error }, own.status);
  const days = (await c.req.json().catch(() => null))?.days;
  if (!isLinkDays(days)) return c.json({ error: LINK_DAYS_ERROR }, 400);
  if (own.doc.privacy !== "private") return c.json({ error: "Only a private paste can have a secret link" }, 400);
  return c.json({ link: await openLink(own.doc.id, days) });
});

// DELETE /api/documents/:slug/link — turn the secret link off for good.
app.delete("/:slug/link", requireAuth, async (c) => {
  const own = await ownDoc(c.req.param("slug"), c.var.user!.id);
  if (!own.doc) return c.json({ error: own.error }, own.status);
  await removeLink(own.doc.id);
  return c.json({ ok: true });
});

// GET /api/documents/:slug/link/requests — who asked to open the expired link again. Marks them read (the bell).
app.get("/:slug/link/requests", requireAuth, async (c) => {
  const own = await ownDoc(c.req.param("slug"), c.var.user!.id);
  if (!own.doc) return c.json({ error: own.error }, own.status);
  const { items: requests, meta } = await listRequests(
    own.doc.id,
    pageParams((k) => c.req.query(k), { defaultLimit: 20, maxLimit: 50 })
  );
  await db.prepare("UPDATE link_requests SET read_at = unixepoch() WHERE doc_id = ? AND read_at IS NULL").run(own.doc.id);
  return c.json({ requests, ...meta });
});

// DELETE /api/documents/:slug/link/requests/:id — dismiss a request without opening the link.
app.delete("/:slug/link/requests/:id", requireAuth, async (c) => {
  const own = await ownDoc(c.req.param("slug"), c.var.user!.id);
  if (!own.doc) return c.json({ error: own.error }, own.status);
  await db.prepare("DELETE FROM link_requests WHERE id = ? AND doc_id = ?").run(Number(c.req.param("id")), own.doc.id);
  return c.json({ ok: true });
});

export default app;
