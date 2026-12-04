import { apiFetch } from "./client";

export interface FocusReasons {
  views_7d: number;
  last_seen_at: number | null;
  last_other: { handle: string; display_name: string | null; kind: "edit" | "comment"; at: number } | null;
  new_comments: number;
  updated_since_seen: boolean;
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
}

export interface PinState {
  pinned: boolean;
  expires_at: number | null;
}

export const focusApi = {
  list: (limit = 8) => apiFetch<{ items: FocusItem[] }>(`/api/focus?limit=${limit}`),
  getPin: (slug: string) => apiFetch<PinState>(`/api/focus/pins/${slug}`),
  pin: (slug: string, expires_at: number | null) =>
    apiFetch<PinState>(`/api/focus/pins/${slug}`, { method: "PUT", body: JSON.stringify({ expires_at }) }),
  unpin: (slug: string) => apiFetch<{ ok: true }>(`/api/focus/pins/${slug}`, { method: "DELETE" }),
};

/**
 * The focus list query, shared by My Pastes and "Jump back in". Always stale: the list changes as
 * soon as the user opens, edits or pins a paste elsewhere, so coming back shows the cached list at
 * once and refreshes it straight away (the app-wide default would keep it for 30 s).
 */
export const focusQuery = (limit: number) => ({
  queryKey: ["focus", limit] as const,
  queryFn: () => focusApi.list(limit),
  staleTime: 0,
});
