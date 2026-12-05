import { apiFetch } from "./client";
import { withPage, type PageMeta } from "./paging";
import type { User } from "./auth";
import { withFilterQuery, type ListFilter } from "../lib/listFilters";

export interface PublicProfile {
  id: number;
  handle: string;
  display_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  created_at: number;
}

export const usersApi = {
  getProfile: (handle: string, page = 1, limit = 30, filter?: ListFilter) =>
    apiFetch<{ user: User | PublicProfile; docs: any[] } & PageMeta>(
      withPage(filter ? withFilterQuery(`/api/users/${handle}`, filter) : `/api/users/${handle}`, page, limit)
    ),

  updateMe: (data: {
    display_name?: string;
    bio?: string;
    avatar_url?: string;
    current_password?: string;
    new_password?: string;
  }) =>
    apiFetch<{ user: User }>("/api/users/me", {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  resolve: (q: string) =>
    apiFetch<{ user: { id: number; handle: string; display_name: string | null; avatar_url: string | null } }>(
      `/api/users/resolve?q=${encodeURIComponent(q)}`
    ),

  search: (q: string) =>
    apiFetch<{ users: { id: number; handle: string; display_name: string | null }[] }>(
      `/api/users/search?q=${encodeURIComponent(q)}`
    ),
};
