import { db } from "../db/client.js";
import { viewableSql } from "./docAccess.js";
import { listFilterSql, NO_FILTER, type ListFilter } from "./listFilters.js";

/**
 * The focus list: the pastes a user is busy with right now. Every view, edit and comment is
 * recorded in document_activity; a paste's score sums those events, each weighted by kind and
 * halved every HALF_LIFE_S, so a paste nobody touches fades out of the list on its own.
 * Pins (document_pins) put a paste at the top until they expire.
 */

export const HALF_LIFE_S = 3 * 86400;
/** Events older than this no longer count (by then they weigh under 1% of a fresh one). */
export const WINDOW_S = 21 * 86400;
/** Activity rows older than this are pruned. */
export const KEEP_S = 30 * 86400;
/** Repeated events of one kind by one person on one paste within this window are one session. */
export const SESSION_S = 30 * 60;
/** Pastes scoring below this (about one view ~10 days ago) are left out. */
export const MIN_SCORE = 0.1;
/** Pins can be set at most this far ahead (or without an expiry). */
export const MAX_PIN_S = 366 * 86400;

export type ActivityKind = "view" | "edit" | "comment";
/** What a scored event is: the user's own activity, a teammate's edit/comment, or a mention/reply to them. */
export type EventKind = ActivityKind | "teammate" | "mention";

export const WEIGHTS: Record<EventKind, number> = {
  view: 1,
  edit: 3,
  comment: 3,
  teammate: 2,
  mention: 4,
};

export type ScoredEvent = { doc_id: number; kind: EventKind; at: number };

/** Sum each paste's events, weighted by kind and decayed by age. Pure, for tests. */
export function scoreEvents(events: ScoredEvent[], now: number): Map<number, number> {
  const scores = new Map<number, number>();
  for (const e of events) {
    const age = Math.max(0, now - e.at);
    if (age > WINDOW_S) continue;
    const s = WEIGHTS[e.kind] * Math.pow(0.5, age / HALF_LIFE_S);
    scores.set(e.doc_id, (scores.get(e.doc_id) ?? 0) + s);
  }
  return scores;
}

const nowS = () => Math.floor(Date.now() / 1000);

/**
 * Record that a user viewed, edited or commented on a paste. Repeats within SESSION_S move the
 * last event forward instead of adding one, so refreshes and save bursts don't inflate the score
 * but "last seen" stays current. Best-effort: a failure never breaks the request that caused it.
 */
export async function recordActivity(userId: number, docId: number, kind: ActivityKind): Promise<void> {
  try {
    const now = nowS();
    const bumped = await db
      .prepare(
        `UPDATE document_activity SET at = ? WHERE rowid = (
           SELECT rowid FROM document_activity
            WHERE user_id = ? AND doc_id = ? AND kind = ? AND at >= ?
            ORDER BY at DESC LIMIT 1)`
      )
      .run(now, userId, docId, kind, now - SESSION_S);
    if (bumped.changes === 0) {
      await db.prepare("INSERT INTO document_activity (user_id, doc_id, kind, at) VALUES (?, ?, ?, ?)").run(userId, docId, kind, now);
      await db.prepare("DELETE FROM document_activity WHERE user_id = ? AND doc_id = ? AND at < ?").run(userId, docId, now - KEEP_S);
    }
  } catch (err) {
    console.error("recordActivity failed", err);
  }
}

// ── Pins ────────────────────────────────────────────────────────────────────

export type Pin = { pinned_at: number; expires_at: number | null };

/** null = no expiry; otherwise a unix time in the future and within MAX_PIN_S. */
export function validPinExpiry(v: unknown, now = nowS()): { ok: true; expires_at: number | null } | { ok: false; error: string } {
  if (v === null) return { ok: true, expires_at: null };
  if (typeof v !== "number" || !Number.isInteger(v)) return { ok: false, error: "expires_at must be a unix time in seconds, or null" };
  if (v <= now) return { ok: false, error: "expires_at must be in the future" };
  if (v > now + MAX_PIN_S) return { ok: false, error: "A pin can last at most a year" };
  return { ok: true, expires_at: v };
}

export async function getPin(userId: number, docId: number): Promise<Pin | null> {
  const pin = await db
    .query<Pin, [number, number, number]>(
      "SELECT pinned_at, expires_at FROM document_pins WHERE user_id = ? AND doc_id = ? AND (expires_at IS NULL OR expires_at > ?)"
    )
    .get(userId, docId, nowS());
  return pin ?? null;
}

export async function pinDoc(userId: number, docId: number, expiresAt: number | null): Promise<Pin> {
  await db
    .prepare(
      `INSERT INTO document_pins (user_id, doc_id, pinned_at, expires_at) VALUES (?, ?, unixepoch(), ?)
       ON CONFLICT (user_id, doc_id) DO UPDATE SET pinned_at = unixepoch(), expires_at = excluded.expires_at`
    )
    .run(userId, docId, expiresAt);
  return (await getPin(userId, docId))!;
}

export async function unpinDoc(userId: number, docId: number): Promise<void> {
  await db.prepare("DELETE FROM document_pins WHERE user_id = ? AND doc_id = ?").run(userId, docId);
}

// ── The list ────────────────────────────────────────────────────────────────

export type FocusReasons = {
  /** Times the user opened it in the last 7 days (one per 30-minute session). */
  views_7d: number;
  /** The user's latest view, edit or comment on it, if any in the window. */
  last_seen_at: number | null;
  /** The latest edit or comment by someone else (never their views). */
  last_other: { handle: string; display_name: string | null; kind: "edit" | "comment"; at: number } | null;
  /** Comments by others since the user last looked. */
  new_comments: number;
  /** Someone else edited it since the user last looked. */
  updated_since_seen: boolean;
};

/** One event behind a paste's score, newest first. `by` null = the user; teammates' views are never listed. */
export type ActivityEvent = {
  by: string | null;
  kind: "view" | "edit" | "comment" | "mention" | "reply";
  at: number;
};

/** How many events each focus item lists (the tooltip on the activity strip). */
export const ACTIVITY_MAX = 6;

/** How many days the activity strip covers: the scoring window. */
export const STRIP_DAYS = WINDOW_S / 86400;

/** Events per day for the activity strip, oldest first; the last entry is the last 24 hours. */
export type DayCounts = { you: number[]; team: number[] };

/**
 * Count a paste's events per day over the last STRIP_DAYS days (rolling 24-hour days ending now).
 * `you` = the user's own events; `team` = everyone else's (teammates' edits and comments, mentions,
 * replies, and replies Claude posted). Older events are dropped. Pure, for tests.
 */
export function dayCounts(events: ActivityEvent[], now: number): DayCounts {
  const you = new Array<number>(STRIP_DAYS).fill(0);
  const team = new Array<number>(STRIP_DAYS).fill(0);
  for (const e of events) {
    const daysAgo = Math.floor(Math.max(0, now - e.at) / 86400);
    if (daysAgo >= STRIP_DAYS) continue;
    (e.by === null ? you : team)[STRIP_DAYS - 1 - daysAgo]++;
  }
  return { you, team };
}

export type FocusItem = {
  slug: string;
  title: string;
  language: string;
  privacy: string;
  owner_handle: string;
  owner_display: string | null;
  updated_at: number;
  score: number;
  pin: Pin | null;
  reasons: FocusReasons;
  /**
   * The latest events that count toward the score (at most ACTIVITY_MAX), how many there are in all,
   * and all of them counted per day (the activity strip).
   */
  activity: { events: ActivityEvent[]; total: number; days: DayCounts };
  /** The first lines of the paste's searchable text (code, Markdown, checklist items, sheet values, diagram labels). */
  preview: string[];
};

/** How many lines `preview` has at most, and how long each is. */
export const PREVIEW_LINES = 5;
export const PREVIEW_LINE_MAX = 120;

/** The first non-blank lines of a paste's search text, each cut to PREVIEW_LINE_MAX characters. */
export function previewLines(text: string | null): string[] {
  return (text ?? "")
    .split("\n")
    .filter((l) => l.trim())
    .slice(0, PREVIEW_LINES)
    .map((l) => l.trimEnd().slice(0, PREVIEW_LINE_MAX));
}

type DocRow = {
  id: number;
  slug: string;
  title: string;
  language: string;
  privacy: string;
  group_id: number | null;
  updated_at: number;
  owner_handle: string;
  owner_display: string | null;
  preview_text: string | null;
};

const placeholders = (n: number) => Array.from({ length: n }, () => "?").join(", ");

/** The user's focus list: pinned pastes first (newest pin first), then the rest by score. */
export async function getFocus(userId: number, limit = 8): Promise<FocusItem[]> {
  return (await getFocusPage(userId, limit, 0)).items;
}

/** One page of the focus list, plus how many pastes the whole list has. */
export async function getFocusPage(
  userId: number,
  limit: number,
  offset: number,
  filter: ListFilter = NO_FILTER
): Promise<{ items: FocusItem[]; total: number }> {
  const now = nowS();
  const since = now - WINDOW_S;

  await db.prepare("DELETE FROM document_pins WHERE user_id = ? AND expires_at IS NOT NULL AND expires_at <= ?").run(userId, now);
  const pins = await db
    .query<{ doc_id: number } & Pin, [number]>("SELECT doc_id, pinned_at, expires_at FROM document_pins WHERE user_id = ?")
    .all(userId);
  const pinByDoc = new Map(pins.map((p) => [p.doc_id, { pinned_at: p.pinned_at, expires_at: p.expires_at }]));

  const mine = await db
    .query<{ doc_id: number; kind: ActivityKind; at: number }, [number, number]>(
      "SELECT doc_id, kind, at FROM document_activity WHERE user_id = ? AND at > ?"
    )
    .all(userId, since);

  // Teammates' edits and comments on pastes the user is involved in: worked on lately, pinned, or owns.
  const others = await db
    .query<{ doc_id: number; kind: "edit" | "comment"; at: number; user_id: number }, [number, number, number, number, number, number]>(
      `SELECT a.doc_id, a.kind, a.at, a.user_id FROM document_activity a
        WHERE a.user_id != ? AND a.at > ? AND a.kind IN ('edit', 'comment')
          AND (a.doc_id IN (SELECT doc_id FROM document_activity WHERE user_id = ? AND at > ?)
               OR a.doc_id IN (SELECT doc_id FROM document_pins WHERE user_id = ?)
               OR a.doc_id IN (SELECT id FROM documents WHERE owner_id = ?))`
    )
    .all(userId, since, userId, since, userId, userId);

  const mentions = await db
    .query<{ doc_id: number; at: number; reason: "mention" | "reply"; author_id: number; via: string }, [number, number]>(
      `SELECT c.doc_id, n.created_at AS at, n.reason, c.author_id, c.via FROM comment_notifications n
         JOIN document_comments c ON c.id = n.comment_id
        WHERE n.user_id = ? AND n.reason IN ('mention', 'reply') AND n.created_at > ?`
    )
    .all(userId, since);

  // A teammate's work only adds weight once the user is involved: what they did before the
  // user first opened a paste is what the user then saw.
  const firstMine = new Map<number, number>();
  for (const e of mine) firstMine.set(e.doc_id, Math.min(firstMine.get(e.doc_id) ?? Infinity, e.at));
  const teammateEvents = others.filter((o) => !(o.at < (firstMine.get(o.doc_id) ?? -Infinity)));

  const scores = scoreEvents(
    [
      ...mine,
      ...teammateEvents.map((o) => ({ doc_id: o.doc_id, kind: "teammate" as const, at: o.at })),
      ...mentions.map((m) => ({ doc_id: m.doc_id, kind: "mention" as const, at: m.at })),
    ],
    now
  );

  const candidates = [...new Set([...pinByDoc.keys(), ...scores.keys()])]
    .filter((id) => pinByDoc.has(id) || (scores.get(id) ?? 0) >= MIN_SCORE)
    .sort((a, b) => {
      const pa = pinByDoc.get(a), pb = pinByDoc.get(b);
      if (pa && pb) return pb.pinned_at - pa.pinned_at || (scores.get(b) ?? 0) - (scores.get(a) ?? 0);
      if (pa || pb) return pa ? -1 : 1;
      return (scores.get(b) ?? 0) - (scores.get(a) ?? 0);
    });
  if (candidates.length === 0) return { items: [], total: 0 };

  // Pastes the user can't view any more (left the group, share removed, deleted) drop out here,
  // and so do the ones the list's filters leave out.
  const f = listFilterSql(filter);
  const docs = await db
    .query<DocRow, (number | string)[]>(
      `SELECT d.id, d.slug, d.title, d.language, d.privacy, d.group_id, d.updated_at,
              u.handle AS owner_handle, u.display_name AS owner_display,
              substr(d.search_text, 1, 2000) AS preview_text
         FROM documents d JOIN users u ON u.id = d.owner_id
        WHERE d.id IN (${placeholders(candidates.length)}) AND ${viewableSql("d")}${f.sql}`
    )
    .all(...candidates, userId, userId, userId, ...f.args);
  const docById = new Map(docs.map((d) => [d.id, d]));
  const viewable = candidates.filter((id) => docById.has(id));
  const chosen = viewable.slice(offset, offset + limit);
  if (chosen.length === 0) return { items: [], total: viewable.length };

  // Reasons, so the user can see why each paste is here.
  const lastSeen = new Map<number, number>();
  const views7d = new Map<number, number>();
  for (const e of mine) {
    lastSeen.set(e.doc_id, Math.max(lastSeen.get(e.doc_id) ?? 0, e.at));
    if (e.kind === "view" && e.at > now - 7 * 86400) views7d.set(e.doc_id, (views7d.get(e.doc_id) ?? 0) + 1);
  }
  const lastOther = new Map<number, (typeof others)[number]>();
  for (const o of others) {
    const cur = lastOther.get(o.doc_id);
    if (!cur || o.at > cur.at) lastOther.set(o.doc_id, o);
  }
  const chosenSet = new Set(chosen);
  const otherIds = [
    ...new Set([
      ...[...lastOther.values()].map((o) => o.user_id),
      ...teammateEvents.filter((o) => chosenSet.has(o.doc_id)).map((o) => o.user_id),
      ...mentions.filter((m) => chosenSet.has(m.doc_id) && m.author_id !== userId).map((m) => m.author_id),
    ]),
  ];
  const people = otherIds.length
    ? await db
        .query<{ id: number; handle: string; display_name: string | null }, number[]>(
          `SELECT id, handle, display_name FROM users WHERE id IN (${placeholders(otherIds.length)})`
        )
        .all(...otherIds)
    : [];
  const personById = new Map(people.map((p) => [p.id, p]));

  // Counted from the comments themselves: activity rows fold a burst of comments into one.
  const seenAt = (id: number) => lastSeen.get(id) ?? pinByDoc.get(id)?.pinned_at ?? 0;
  const newComments = new Map<number, number>();
  for (const id of chosen) {
    const row = await db
      .query<{ n: number }, [number, number, number]>(
        "SELECT COUNT(*) AS n FROM document_comments WHERE doc_id = ? AND author_id != ? AND created_at > ?"
      )
      .get(id, userId, Math.max(seenAt(id), since));
    newComments.set(id, row?.n ?? 0);
  }

  // The events behind each score, newest first: the user's own, teammates' that counted, mentions/replies.
  const handleOf = (uid: number) => personById.get(uid)?.handle ?? "someone";
  const activityByDoc = new Map<number, ActivityEvent[]>();
  const push = (docId: number, e: ActivityEvent) => {
    if (!chosenSet.has(docId)) return;
    const list = activityByDoc.get(docId) ?? [];
    list.push(e);
    activityByDoc.set(docId, list);
  };
  for (const e of mine) push(e.doc_id, { by: null, kind: e.kind, at: e.at });
  for (const o of teammateEvents) push(o.doc_id, { by: handleOf(o.user_id), kind: o.kind, at: o.at });
  for (const m of mentions) {
    // A reply the user's own Claude posted for them reads as Claude's.
    const by = m.author_id === userId ? (m.via === "claude" ? "claude" : null) : handleOf(m.author_id);
    push(m.doc_id, { by, kind: m.reason, at: m.at });
  }
  for (const list of activityByDoc.values()) list.sort((a, b) => b.at - a.at);

  const items = chosen.map((id) => {
    const d = docById.get(id)!;
    const lo = lastOther.get(id);
    const person = lo ? personById.get(lo.user_id) : undefined;
    const seen = seenAt(id);
    return {
      slug: d.slug,
      title: d.title,
      language: d.language,
      privacy: d.privacy,
      owner_handle: d.owner_handle,
      owner_display: d.owner_display,
      updated_at: d.updated_at,
      score: Math.round((scores.get(id) ?? 0) * 100) / 100,
      pin: pinByDoc.get(id) ?? null,
      reasons: {
        views_7d: views7d.get(id) ?? 0,
        last_seen_at: lastSeen.get(id) ?? null,
        last_other: lo && person ? { handle: person.handle, display_name: person.display_name, kind: lo.kind, at: lo.at } : null,
        new_comments: newComments.get(id) ?? 0,
        updated_since_seen: others.some((o) => o.doc_id === id && o.kind === "edit" && o.at > seen),
      },
      activity: {
        events: (activityByDoc.get(id) ?? []).slice(0, ACTIVITY_MAX),
        total: activityByDoc.get(id)?.length ?? 0,
        days: dayCounts(activityByDoc.get(id) ?? [], now),
      },
      preview: previewLines(d.preview_text),
    };
  });
  return { items, total: viewable.length };
}
