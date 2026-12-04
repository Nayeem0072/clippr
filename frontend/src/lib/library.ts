import type { LibraryItem, LibraryView } from "../api/library";

/** The Library page's tabs. Unread sends sit at the top of Shared (the API's `unread` view isn't a tab). */
export type LibraryTab = Exclude<LibraryView, "unread">;
export const LIBRARY_TABS: LibraryTab[] = ["all", "shared", "saved"];

/** The tab in `?view=`; old `?view=unread` links open Shared, where unread pastes come first. */
export function parseLibraryView(v: string | null): LibraryTab {
  if (v === "unread") return "shared";
  return LIBRARY_TABS.includes(v as LibraryTab) ? (v as LibraryTab) : "all";
}

/** Whether a row belongs on a tab (mirrors the server's `inView`). All = your pastes + saved ones. */
export function inLibraryTab(item: LibraryItem, view: LibraryView): boolean {
  if (view === "unread") return item.unread;
  if (view === "shared") return !!(item.sent || item.shared);
  if (view === "saved") return item.saved_at !== null;
  return item.mine || item.saved_at !== null;
}

export type LibraryTag = { label: string; accent: boolean };

/** The labels on a row: Unread (the accent badge), then how the paste got into your library. */
export function libraryTags(item: LibraryItem): LibraryTag[] {
  const tags: LibraryTag[] = [];
  if (item.unread) tags.push({ label: "Unread", accent: true });
  if (item.sent) tags.push({ label: "Sent", accent: false });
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
  if (parts.length === 0) parts.push(item.mine || item.owner_handle === me ? "yours" : `by @${item.owner_handle}`);
  if (item.saved_at !== null) parts.push("you saved it");
  return parts.join(" · ");
}
