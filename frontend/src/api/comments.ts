import { apiFetch } from "./client";

export interface PasteComment {
  id: number;
  parent_id: number | null;
  body: string;
  /** "claude" when posted through Claude (MCP). */
  via: "web" | "claude";
  mentions_claude: boolean;
  author: { id: number; handle: string; display_name: string | null };
  created_at: number;
  edited_at: number | null;
  resolved_at: number | null;
  /** Handle of who resolved the thread. */
  resolved_by: string | null;
}

export const commentsApi = {
  list: (slug: string) =>
    apiFetch<{ comments: PasteComment[]; can_comment: boolean; can_moderate: boolean }>(`/api/documents/${slug}/comments`),

  add: (slug: string, body: string, parent_id?: number) =>
    apiFetch<{ comment: PasteComment }>(`/api/documents/${slug}/comments`, {
      method: "POST",
      body: JSON.stringify({ body, parent_id }),
    }),

  edit: (id: number, body: string) =>
    apiFetch<{ comment: unknown }>(`/api/comments/${id}`, { method: "PATCH", body: JSON.stringify({ body }) }),

  resolve: (id: number, resolved: boolean) =>
    apiFetch<{ comment: unknown }>(`/api/comments/${id}/resolve`, { method: "POST", body: JSON.stringify({ resolved }) }),

  remove: (id: number) => apiFetch<{ ok: true }>(`/api/comments/${id}`, { method: "DELETE" }),

  markNotificationRead: (id: number) =>
    apiFetch<{ ok: true }>(`/api/comments/notifications/${id}/read`, { method: "PATCH" }),
};
