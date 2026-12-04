import { apiFetch } from "./client";
import { withPage, type PageMeta } from "./paging";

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
  /** @claude requests: Claude has replied after it in the thread. */
  answered: boolean;
}

export const commentsApi = {
  /** One page of threads (each with its replies); `total` counts threads, `comment_count` comments. */
  list: (slug: string, page = 1, limit = 30) =>
    apiFetch<{ comments: PasteComment[]; comment_count: number; can_comment: boolean; can_moderate: boolean } & PageMeta>(
      withPage(`/api/documents/${slug}/comments`, page, limit)
    ),

  add: (slug: string, body: string, parent_id?: number) =>
    apiFetch<{ comment: PasteComment }>(`/api/documents/${slug}/comments`, {
      method: "POST",
      body: JSON.stringify({ body, parent_id }),
    }),

  edit: (id: number, body: string) =>
    apiFetch<{ comment: unknown }>(`/api/comments/${id}`, { method: "PATCH", body: JSON.stringify({ body }) }),

  remove: (id: number) => apiFetch<{ ok: true }>(`/api/comments/${id}`, { method: "DELETE" }),

  markNotificationRead: (id: number) =>
    apiFetch<{ ok: true }>(`/api/comments/notifications/${id}/read`, { method: "PATCH" }),
};
