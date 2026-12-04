import type { FocusReasons } from "../api/focus";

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
