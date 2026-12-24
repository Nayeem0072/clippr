// Handles that would shadow a top-level frontend route (e.g. /mux, /search), since
// profiles live at /:handle. Keep in sync with the routes in frontend/src/App.tsx.
export const RESERVED_HANDLES = new Set([
  "api", "docs", "join", "new", "paste", "login", "signup", "logout", "search", "trending",
  "settings", "groups", "shared", "saved", "focus", "mux", "collections", "admin", "health", "og", "oauth",
  "whats-new", "claude", "library", "planner", "s",
]);

export function isReservedHandle(handle: string): boolean {
  return RESERVED_HANDLES.has(handle.toLowerCase());
}
