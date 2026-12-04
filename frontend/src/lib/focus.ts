import type { ActivityEvent, FocusItem, FocusReasons } from "../api/focus";

/**
 * Helpers for the Focus list (pages/focus, components/focus). The server ranks pastes by recent
 * activity; pins keep one at the top until it expires.
 */

export type PinChoice = "today" | "week" | "forever";

export const PIN_CHOICES: { id: PinChoice; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "week", label: "For a week" },
  { id: "forever", label: "Until I unpin" },
];

/** When a pin made now should expire (unix seconds), or null for no expiry. "Today" ends at local midnight. */
export function pinExpiry(choice: PinChoice, now = new Date()): number | null {
  if (choice === "forever") return null;
  if (choice === "week") return Math.floor(now.getTime() / 1000) + 7 * 86400;
  const end = new Date(now);
  end.setHours(24, 0, 0, 0);
  return Math.floor(end.getTime() / 1000);
}

const DAY_FMT = new Intl.DateTimeFormat("en-US", { weekday: "short" });
const DATE_FMT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

/** "Pinned", "Pinned today", "Pinned until Fri", "Pinned until Dec 24". */
export function pinLabel(expiresAt: number | null, now = new Date()): string {
  if (expiresAt === null) return "Pinned";
  const end = new Date(expiresAt * 1000);
  const endOfToday = new Date(now);
  endOfToday.setHours(24, 0, 0, 0);
  if (end.getTime() <= endOfToday.getTime()) return "Pinned today";
  // Only a time just after midnight (a "Today" pin) means "through yesterday's date": show the last full day.
  const lastDay = end.getHours() === 0 && end.getMinutes() === 0 ? new Date(end.getTime() - 1) : end;
  const days = (lastDay.getTime() - now.getTime()) / 86400000;
  return `Pinned until ${days < 6 ? DAY_FMT.format(lastDay) : DATE_FMT.format(lastDay)}`;
}

function ago(at: number, nowS: number): string {
  const s = Math.max(0, nowS - at);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/** Why a paste is in focus: "opened 6× this week · @rahim edited 2h ago · 1 new comment". */
export function focusReason(r: FocusReasons, nowS = Math.floor(Date.now() / 1000)): string {
  const parts: string[] = [];
  if (r.views_7d > 1) parts.push(`opened ${r.views_7d}× this week`);
  if (r.last_other) parts.push(`@${r.last_other.handle} ${r.last_other.kind === "edit" ? "edited" : "commented"} ${ago(r.last_other.at, nowS)}`);
  if (r.new_comments > 0) parts.push(`${r.new_comments} new comment${r.new_comments === 1 ? "" : "s"}`);
  if (parts.length === 0 && r.last_seen_at) parts.push(`you were here ${ago(r.last_seen_at, nowS)}`);
  return parts.join(" · ");
}

// ── Activities tabs (pages/user/Activities.tsx) ────────────────────────────

export type PastesView = "focus" | "team";
export const PASTES_VIEWS: PastesView[] = ["focus", "team"];

export function parseView(v: string | null): PastesView {
  return PASTES_VIEWS.includes(v as PastesView) ? (v as PastesView) : "focus";
}

/** Score thresholds for 1–5 heat bars. One fresh view scores 1, an edit 3, a mention 4; all halve every 3 days. */
const HEAT_STEPS = [0.5, 1.5, 3, 5, 8];

/** A focus score as an importance level of 0–5 (shown in the activity strip's tooltip; 0 = fading out). */
export function heatLevel(score: number): number {
  return HEAT_STEPS.filter((t) => score >= t).length;
}

/** True when a Focus-tab item belongs under "Fading out": quiet for a while and not pinned. */
export function isFading(item: Pick<FocusItem, "score" | "pin">): boolean {
  return !item.pin && heatLevel(item.score) === 0;
}

/** The items each focus-based tab shows, in rank order. */
export function itemsForView(items: FocusItem[], view: PastesView): FocusItem[] {
  if (view === "team") return items.filter((i) => i.reasons.last_other);
  return items;
}

/** Case-insensitive match on title or language (the Activities filter box). */
export function matchesFilter(item: { title: string; language: string }, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return item.title.toLowerCase().includes(needle) || item.language.toLowerCase().includes(needle);
}

// ── Mux panes: count a view only when the user interacts with a pane ──────

/** The server folds repeat views within 30 minutes; don't send more often than that. */
export const SEEN_EVERY_MS = 30 * 60 * 1000;

/** Whether a pane interaction should report a view, given when the last one was sent (null = never). */
export function seenDue(lastSentAt: number | null, now: number): boolean {
  return lastSentAt === null || now - lastSentAt >= SEEN_EVERY_MS;
}

// ── Activity strip (components/focus/ActivityStrip.tsx) ────────────────────

/** One bar of the strip: your events and everyone else's in its days; `today` = it holds the last 24 hours. */
export type StripBar = { you: number; team: number; today: boolean };

/** Group the per-day counts (oldest first) into `bars` bars of equal days: 21 on desktop, 7 on phones. */
export function stripBars(days: { you: number[]; team: number[] }, bars: number): StripBar[] {
  const n = days.you.length;
  const sum = (a: number[], from: number, to: number) => a.slice(from, to).reduce((s, x) => s + x, 0);
  return Array.from({ length: bars }, (_, b) => {
    const from = Math.floor((b * n) / bars);
    const to = Math.floor(((b + 1) * n) / bars);
    return { you: sum(days.you, from, to), team: sum(days.team, from, to), today: b === bars - 1 };
  });
}

/** How dark a bar is: 0 (nothing) to 3 (three or more of your events). */
export function barShade(you: number): 0 | 1 | 2 | 3 {
  return Math.min(you, 3) as 0 | 1 | 2 | 3;
}

/** "Busiest day: 2 days ago · active 6 of 21 days", or null with no activity. */
export function stripSummary(days: { you: number[]; team: number[] }): string | null {
  const n = days.you.length;
  let peak = 0, peakI = -1, active = 0;
  for (let i = 0; i < n; i++) {
    const all = days.you[i] + days.team[i];
    if (all > 0) active++;
    if (all >= peak && all > 0) { peak = all; peakI = i; } // ties go to the most recent day
  }
  if (peakI < 0) return null;
  const ago = n - 1 - peakI;
  const when = ago === 0 ? "today" : ago === 1 ? "yesterday" : `${ago} days ago`;
  return `Busiest day: ${when} · active ${active} of ${n} days`;
}

// ── Activity strip tooltip ─────────────────────────────────────────────────

const YOU: Record<ActivityEvent["kind"], string> = {
  view: "You opened it",
  edit: "You edited it",
  comment: "You commented",
  mention: "You were mentioned",
  reply: "You got a reply",
};
const THEY: Record<ActivityEvent["kind"], string> = {
  view: "opened it",
  edit: "edited it",
  comment: "commented",
  mention: "mentioned you",
  reply: "replied to you",
};

/** One line of the meter's tooltip: "@rahim edited it · 2h ago", "You opened it · 3d ago", "Claude replied to you · 5m ago". */
export function activityLine(e: ActivityEvent, nowS = Math.floor(Date.now() / 1000)): string {
  const what = e.by === null ? YOU[e.kind] : e.by === "claude" ? `Claude ${THEY[e.kind]}` : `@${e.by} ${THEY[e.kind]}`;
  return `${what} · ${ago(e.at, nowS)}`;
}
