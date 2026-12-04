import type { LibraryItem, LibraryView } from "../api/library";

export const LIBRARY_VIEWS: LibraryView[] = ["all", "unread", "shared", "saved"];

export function parseLibraryView(v: string | null): LibraryView {
  return LIBRARY_VIEWS.includes(v as LibraryView) ? (v as LibraryView) : "all";
}

export type LibraryTag = { label: string; accent: boolean };

/** The labels on a row: how the paste got into your library. */
export function libraryTags(item: LibraryItem): LibraryTag[] {
  const tags: LibraryTag[] = [];
  if (item.sent) tags.push({ label: "Sent", accent: true });
  if (item.shared) tags.push({ label: "Shared privately", accent: false });
  if (item.saved_at !== null) tags.push({ label: "Saved", accent: false });
  return tags;
}

/** "@rahim sent you this", "@rahim and 2 others sent you this", "@tanvir shared it privately with you", "by @kim · you saved it". */
export function libraryHow(item: LibraryItem, me?: string): string {
  const parts: string[] = [];
  if (item.sent) {
    const others = item.senders - 1;
    parts.push(`@${item.sent.by_handle}${others > 0 ? ` and ${others} other${others === 1 ? "" : "s"}` : ""} sent you this`);
  }
  if (item.shared) parts.push(`@${item.shared.by_handle} shared it privately with you`);
  if (parts.length === 0) parts.push(item.owner_handle === me ? "yours" : `by @${item.owner_handle}`);
  if (item.saved_at !== null) parts.push("you saved it");
  return parts.join(" · ");
}
