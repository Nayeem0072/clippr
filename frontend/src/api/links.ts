import { apiFetch } from "./client";
import { withPage, type PageMeta } from "./paging";

export interface SecretLink {
  key: string;
  expires_at: number;
}

/** What a visitor gets: the paste while the link is open, only its title and owner once it has expired. */
export type LinkView = {
  title: string;
  owner: { handle: string; display_name: string | null };
  expires_at: number;
} & (
  | { open: false }
  | { open: true; doc: { content: string; language: string; highlighted_html: string | null; updated_at: number } }
);

/** Someone asking to open an expired link again; `name` is set for visitors without an account. */
export interface LinkRequest {
  id: number;
  handle: string | null;
  name: string | null;
  message: string | null;
  created_at: number;
}

export const linksApi = {
  view: (key: string) => apiFetch<LinkView>(`/api/links/${encodeURIComponent(key)}`),

  request: (key: string, data: { name?: string; message?: string }) =>
    apiFetch<{ ok: true }>(`/api/links/${encodeURIComponent(key)}/requests`, { method: "POST", body: JSON.stringify(data) }),

  /** Owner: open the paste's link for `days` from now, making it if there is none. Answers the waiting requests. */
  open: (slug: string, days: number) =>
    apiFetch<{ link: SecretLink }>(`/api/documents/${slug}/link`, { method: "PUT", body: JSON.stringify({ days }) }),

  turnOff: (slug: string) => apiFetch<{ ok: true }>(`/api/documents/${slug}/link`, { method: "DELETE" }),

  /** Owner: the waiting requests, newest first. Marks them read. */
  requests: (slug: string, page = 1, limit = 20) =>
    apiFetch<{ requests: LinkRequest[] } & PageMeta>(withPage(`/api/documents/${slug}/link/requests`, page, limit)),

  dismiss: (slug: string, id: number) =>
    apiFetch<{ ok: true }>(`/api/documents/${slug}/link/requests/${id}`, { method: "DELETE" }),
};
