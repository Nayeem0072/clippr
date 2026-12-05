import { apiFetch } from "./client";
import { withFilterQuery, type ListFilter } from "../lib/listFilters";

export type LibraryView = "all" | "unread" | "shared" | "saved";

/** One paste in the Library: yours, sent to you, shared privately with you, and/or saved by you. */
export interface LibraryItem {
  slug: string;
  title: string;
  language: string;
  privacy: string;
  group_id: number | null;
  owner_handle: string;
  owner_display: string | null;
  /** Newest of sent.at, shared.at, saved_at and (your own pastes) the last change. */
  at: number;
  /** The newest send of it to you. */
  sent: { by_handle: string; by_display: string | null; message: string | null; at: number } | null;
  /** How many people sent it to you. */
  senders: number;
  shared: { by_handle: string; by_display: string | null; at: number } | null;
  saved_at: number | null;
  unread: boolean;
  /** You own this paste. */
  mine: boolean;
}

export interface LibraryPage {
  items: LibraryItem[];
  counts: Record<LibraryView, number>;
  total: number;
  page: number;
  limit: number;
  has_more: boolean;
}

export const libraryApi = {
  list: (view: LibraryView, page = 1, limit = 30, q?: string, filter?: ListFilter) => {
    const params = new URLSearchParams({ view, page: String(page), limit: String(limit) });
    if (q) params.set("q", q);
    const path = `/api/library?${params}`;
    return apiFetch<LibraryPage>(filter ? withFilterQuery(path, filter) : path);
  },
  unread: () => apiFetch<{ count: number }>("/api/library/unread"),
  readAll: () => apiFetch<{ ok: true; updated: number }>("/api/library/read-all", { method: "POST" }),
};

/** The nav badge: pastes with an unread send or private share. */
export const libraryUnreadQuery = {
  queryKey: ["library-unread"],
  queryFn: libraryApi.unread,
  refetchInterval: 30_000,
} as const;
