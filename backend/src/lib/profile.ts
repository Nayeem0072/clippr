/**
 * A user's profile page: the pastes a viewer can see there (public ones, plus group pastes of
 * groups the viewer is in; never private ones), counts by kind, and the owner's profile pins.
 */
import { db } from "../db/client.js";
import { viewableSql } from "./docAccess.js";
import { kindOf, listFilterSql, PASTE_KINDS, type ListFilter, type PasteKind } from "./listFilters.js";
import { pagedQuery, type PageParams } from "./pagination.js";

export const MAX_PROFILE_PINS = 6;

export type ProfileDoc = {
  slug: string;
  title: string;
  language: string;
  privacy: "public" | "group";
  group_name: string | null;
  group_slug: string | null;
  excerpt: string;
  created_at: number;
  updated_at: number;
};

const COLUMNS = `d.slug, d.title, d.language, d.privacy,
  g.name AS group_name, g.slug AS group_slug,
  substr(COALESCE(d.search_text, ''), 1, 160) AS excerpt, d.created_at, d.updated_at`;
const FROM = `FROM documents d LEFT JOIN groups g ON g.id = d.group_id AND d.privacy = 'group'`;
/** Owner's pastes the viewer may see on the profile: takes owner id, then the viewer id three times. */
const ON_PROFILE = `d.owner_id = ? AND d.privacy != 'private' AND ${viewableSql("d")}`;

const viewerArgs = (viewerId: number | null) => {
  const v = viewerId ?? 0;
  return [v, v, v];
};

const likeArg = (q: string) => `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

export async function profileDocs(
  ownerId: number,
  viewerId: number | null,
  opts: { filter: ListFilter; q: string; page: PageParams }
) {
  const f = listFilterSql(opts.filter);
  const args: unknown[] = [ownerId, ...viewerArgs(viewerId), ...f.args];
  let search = "";
  if (opts.q) {
    search = ` AND (d.title LIKE ? ESCAPE '\\' OR d.search_text LIKE ? ESCAPE '\\')`;
    args.push(likeArg(opts.q), likeArg(opts.q));
  }
  return pagedQuery<ProfileDoc>(
    `SELECT ${COLUMNS} ${FROM} WHERE ${ON_PROFILE}${f.sql}${search} ORDER BY d.updated_at DESC, d.id DESC`,
    args,
    opts.page
  );
}

/** How many profile pastes the viewer can see, by kind (ignores filters and search). */
export async function profileKindCounts(ownerId: number, viewerId: number | null): Promise<Record<PasteKind, number>> {
  const rows = await db
    .query<{ language: string; n: number }, unknown[]>(
      `SELECT d.language, COUNT(*) AS n FROM documents d WHERE ${ON_PROFILE} GROUP BY d.language`
    )
    .all(ownerId, ...viewerArgs(viewerId));
  const counts = Object.fromEntries(PASTE_KINDS.map((k) => [k, 0])) as Record<PasteKind, number>;
  for (const r of rows) counts[kindOf(r.language)] += r.n;
  return counts;
}

/** The owner's profile pins the viewer can see, in the owner's order. */
export async function profilePins(ownerId: number, viewerId: number | null): Promise<ProfileDoc[]> {
  return db
    .query<ProfileDoc, unknown[]>(
      `SELECT ${COLUMNS} ${FROM} JOIN profile_pins pp ON pp.doc_id = d.id AND pp.user_id = d.owner_id
       WHERE ${ON_PROFILE} ORDER BY pp.position, pp.pinned_at LIMIT ${MAX_PROFILE_PINS}`
    )
    .all(ownerId, ...viewerArgs(viewerId));
}

export type PinResult = { ok: true } | { ok: false; status: 400 | 403 | 404 | 409; error: string };

/** Pin one of your own public or group pastes to your profile, at the end (idempotent). */
export async function pinToProfile(userId: number, slug: string): Promise<PinResult> {
  const doc = await db
    .query<{ id: number; owner_id: number; privacy: string }, [string]>("SELECT id, owner_id, privacy FROM documents WHERE slug = ?")
    .get(slug);
  if (!doc) return { ok: false, status: 404, error: "Not found" };
  if (doc.owner_id !== userId) return { ok: false, status: 403, error: "You can only pin your own pastes" };
  if (doc.privacy === "private") return { ok: false, status: 400, error: "Private pastes can't be pinned to your profile" };

  return db.transaction(async (): Promise<PinResult> => {
    const has = await db.query<{ n: number }, [number, number]>("SELECT 1 AS n FROM profile_pins WHERE user_id = ? AND doc_id = ?").get(userId, doc.id);
    if (has) return { ok: true };
    const { n } = (await db
      .query<{ n: number }, [number]>(
        "SELECT COUNT(*) AS n FROM profile_pins pp JOIN documents d ON d.id = pp.doc_id WHERE pp.user_id = ? AND d.privacy != 'private'"
      )
      .get(userId))!;
    if (n >= MAX_PROFILE_PINS) return { ok: false, status: 409, error: `You can pin up to ${MAX_PROFILE_PINS} pastes` };
    await db
      .prepare(
        "INSERT INTO profile_pins (user_id, doc_id, position) VALUES (?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM profile_pins WHERE user_id = ?))"
      )
      .run(userId, doc.id, userId);
    return { ok: true };
  });
}

export async function unpinFromProfile(userId: number, slug: string): Promise<boolean> {
  const doc = await db.query<{ id: number }, [string]>("SELECT id FROM documents WHERE slug = ?").get(slug);
  if (!doc) return false;
  await db.prepare("DELETE FROM profile_pins WHERE user_id = ? AND doc_id = ?").run(userId, doc.id);
  return true;
}

/** Put the given pinned pastes first, in that order; other pins keep their order after them. */
export async function reorderProfilePins(userId: number, slugs: string[]): Promise<PinResult> {
  return db.transaction(async (): Promise<PinResult> => {
    const pins = await db
      .query<{ doc_id: number; slug: string }, [number]>(
        "SELECT pp.doc_id, d.slug FROM profile_pins pp JOIN documents d ON d.id = pp.doc_id WHERE pp.user_id = ? ORDER BY pp.position, pp.pinned_at"
      )
      .all(userId);
    const bySlug = new Map(pins.map((p) => [p.slug, p.doc_id]));
    if (new Set(slugs).size !== slugs.length || slugs.some((s) => !bySlug.has(s)))
      return { ok: false, status: 400, error: "slugs must be your pinned pastes, each once" };
    const order = [...slugs.map((s) => bySlug.get(s)!), ...pins.filter((p) => !slugs.includes(p.slug)).map((p) => p.doc_id)];
    for (const [i, docId] of order.entries())
      await db.prepare("UPDATE profile_pins SET position = ? WHERE user_id = ? AND doc_id = ?").run(i + 1, userId, docId);
    return { ok: true };
  });
}
