export interface AuthUser {
  id: number;
  handle: string;
  email: string;
  display_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  created_at: number;
}

export interface Document {
  id: number;
  slug: string;
  title: string;
  content: string;
  language: string;
  highlighted_html: string | null;
  search_text?: string | null;
  preview_svg?: string | null;
  privacy: "public" | "group" | "private";
  group_id: number | null;
  collection_id?: number | null;
  owner_id: number;
  created_at: number;
  updated_at: number;
}

export interface Collection {
  id: number;
  name: string;
  owner_id: number;
  group_id: number | null;
  created_at: number;
  updated_at: number;
}

export interface Group {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  visibility: "public" | "private";
  owner_id: number;
  created_at: number;
  updated_at: number;
}

export interface GroupMember {
  group_id: number;
  user_id: number;
  role: "owner" | "admin" | "member";
  joined_at: number;
}

/** @deprecated Use Group */
export type Org = Group;
/** @deprecated Use GroupMember */
export type OrgMember = GroupMember;

// Hono context variable types
export type Variables = {
  user: AuthUser;
  /** How the caller authenticated: browser session (JWT) or API token (`clp_…`). */
  authVia?: "session" | "token";
};
