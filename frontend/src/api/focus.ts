import { apiFetch } from "./client";
import { withPage, type PageMeta } from "./paging";
import { withFilterQuery, type ListFilter } from "../lib/listFilters";

export interface FocusReasons {
  views_7d: number;
  last_seen_at: number | null;
  last_other: { handle: string; display_name: string | null; kind: "edit" | "comment"; at: number } | null;
  new_comments: number;
  updated_since_seen: boolean;
}

/** One event behind a paste's score. `by` null = you; "claude" = a reply your Claude posted for you. */
export interface ActivityEvent {
  by: string | null;
  kind: "view" | "edit" | "comment" | "mention" | "reply";
  at: number;
}

export interface FocusItem {
  slug: string;
  title: string;
  language: string;
  privacy: string;
  owner_handle: string;
  owner_display: string | null;
  updated_at: number;
  score: number;
  pin: { pinned_at: number; expires_at: number | null } | null;
  reasons: FocusReasons;
  /**
   * The latest events behind the score (at most 6), how many there are in all, and all of them
   * counted per day over the last 21 days (oldest first; the last entry is the last 24 hours).
   * `you` = your own events, `team` = everyone else's.
   */
  activity: { events: ActivityEvent[]; total: number; days: { you: number[]; team: number[] } };
  /** The first lines of the paste's text (at most 5): code, Markdown, checklist items, sheet values or diagram labels. */
  preview: string[];
}

export interface PinState {
  pinned: boolean;
  expires_at: number | null;
}

export const focusApi = {
  list: (limit = 8, page = 1, filter?: ListFilter) =>
    apiFetch<{ items: FocusItem[] } & PageMeta>(withPage(filter ? withFilterQuery("/api/focus", filter) : "/api/focus", page, limit)),
  getPin: (slug: string) => apiFetch<PinState>(`/api/focus/pins/${slug}`),
  pin: (slug: string, expires_at: number | null) =>
    apiFetch<PinState>(`/api/focus/pins/${slug}`, { method: "PUT", body: JSON.stringify({ expires_at }) }),
  unpin: (slug: string) => apiFetch<{ ok: true }>(`/api/focus/pins/${slug}`, { method: "DELETE" }),
};

/**
 * The focus list query, shared by Activities and "Jump back in". Always stale: the list changes as
 * soon as the user opens, edits or pins a paste elsewhere, so coming back shows the cached list at
 * once and refreshes it straight away (the app-wide default would keep it for 30 s).
 */
export const focusQuery = (limit: number) => ({
  queryKey: ["focus", limit] as const,
  queryFn: () => focusApi.list(limit),
  staleTime: 0,
});
