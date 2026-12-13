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

/** A paste as a profile shows it: only public or group pastes (group ones carry their group). */
export interface ProfileDoc {
  slug: string;
  title: string;
  language: string;
  privacy: "public" | "group";
  group_name: string | null;
  group_slug: string | null;
  excerpt: string;
  created_at: number;
  updated_at: number;
}

export type KindCounts = Record<"code" | "markdown" | "diagram" | "checklist" | "sheet", number>;

export type ProfilePage = {
  user: User | PublicProfile;
  pins: ProfileDoc[];
  kind_counts: KindCounts;
  docs: ProfileDoc[];
} & PageMeta;

const pins = (path: string, init?: RequestInit) => apiFetch<{ pins: ProfileDoc[] }>(path, init);

export const usersApi = {
  getProfile: (handle: string, page = 1, limit = 30, filter?: ListFilter, q = "") => {
    const path = `/api/users/${encodeURIComponent(handle)}${q ? `?q=${encodeURIComponent(q)}` : ""}`;
    return apiFetch<ProfilePage>(withPage(filter ? withFilterQuery(path, filter) : path, page, limit));
  },

  pinToProfile: (slug: string) => pins(`/api/users/me/pins/${encodeURIComponent(slug)}`, { method: "PUT" }),
  unpinFromProfile: (slug: string) => pins(`/api/users/me/pins/${encodeURIComponent(slug)}`, { method: "DELETE" }),
  reorderProfilePins: (slugs: string[]) => pins("/api/users/me/pins", { method: "PUT", body: JSON.stringify({ slugs }) }),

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
