import { apiFetch } from "./client";
import { fetchAllPages, withPage, type PageMeta } from "./paging";
import { withFilterQuery, type ListFilter } from "../lib/listFilters";

export interface Collection {
  id: number;
  name: string;
  owner_id: number;
  /** null = a personal collection. */
  group_id: number | null;
  group_slug: string | null;
  group_name: string | null;
  doc_count: number;
  /** The viewer may rename / delete it (creator, or a group owner/admin). */
  can_manage: boolean;
  created_at: number;
  updated_at: number;
}

export interface CollectionDoc {
  slug: string;
  title: string;
  language: string;
  privacy: string;
  group_id: number | null;
  view_count: number;
  created_at: number;
  updated_at: number;
  owner_id: number;
  owner_handle: string;
  owner_display: string | null;
}

export const collectionsApi = {
  /** One page of the collections you can see (personal first, then group ones, by name). */
  listPage: (page = 1, groupId?: number, limit = 100) =>
    apiFetch<{ collections: Collection[] } & PageMeta>(
      withPage(groupId !== undefined ? `/api/collections?group_id=${groupId}` : "/api/collections", page, limit)
    ),

  /** Every collection you can see (all pages): pickers and the Collections page need the whole set. */
  list: async (groupId?: number): Promise<{ collections: Collection[] }> => {
    const { items } = await fetchAllPages((page) => collectionsApi.listPage(page, groupId), (p) => p.collections);
    return { collections: items };
  },

  /** The collection and one page of the pastes in it (recently changed first). */
  get: (id: number, page = 1, limit = 50, filter?: ListFilter) =>
    apiFetch<{ collection: Collection; documents: CollectionDoc[] } & PageMeta>(
      withPage(filter ? withFilterQuery(`/api/collections/${id}`, filter) : `/api/collections/${id}`, page, limit)
    ),

  create: (name: string, groupId?: number | null) =>
    apiFetch<{ collection: Collection }>("/api/collections", {
      method: "POST",
      body: JSON.stringify({ name, group_id: groupId ?? null }),
    }),

  rename: (id: number, name: string) =>
    apiFetch<{ collection: Collection }>(`/api/collections/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ name }),
    }),

  remove: (id: number) => apiFetch<{ ok: true }>(`/api/collections/${id}`, { method: "DELETE" }),
};

/**
 * Collections a paste with these settings may go in: the user's personal ones, plus the
 * selected group's when it's a group paste. Mirrors canFileInCollection on the server.
 */
export function collectionsFor(all: Collection[], privacy: string, groupId: number | null): Collection[] {
  return all.filter((c) => c.group_id === null || (privacy === "group" && c.group_id === groupId));
}
