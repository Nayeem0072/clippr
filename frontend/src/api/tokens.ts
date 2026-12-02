import { apiFetch } from "./client";

export interface ApiToken {
  id: number;
  name: string;
  prefix: string;
  kind: "pat" | "oauth";
  client_id: string | null;
  last_used_at: number | null;
  created_at: number;
}

export const tokensApi = {
  list: () => apiFetch<{ tokens: ApiToken[] }>("/api/tokens"),
  create: (name: string) =>
    apiFetch<{ id: number; name: string; token: string }>("/api/tokens", { method: "POST", body: JSON.stringify({ name }) }),
  revoke: (id: number) => apiFetch<{ ok: true }>(`/api/tokens/${id}`, { method: "DELETE" }),
};

export interface OAuthClientInfo {
  client_name: string;
  redirect_host: string;
}

export const oauthApi = {
  client: (query: string) => apiFetch<OAuthClientInfo>(`/api/oauth/client?${query}`),
  decide: (params: Record<string, string>, approve: boolean) =>
    apiFetch<{ redirect: string }>("/api/oauth/approve", { method: "POST", body: JSON.stringify({ ...params, approve }) }),
};
