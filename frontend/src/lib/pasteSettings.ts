import { SUPPORTED_LANGUAGES } from "./constants";
import { LINK_PRIVACY } from "./secretLink";
import type { EditorMode } from "../components/document/DocEditor";

/** The label for a language value ("yaml" → "YAML"); unknown values are shown as they are. */
export function languageLabel(value: string): string {
  return SUPPORTED_LANGUAGES.find((l) => l.value === value)?.label ?? value;
}

/** "Public", "Only me", "Secret link", or the group's name ("Group" until one is picked). */
export function privacyLabel(privacy: string, groupName?: string | null): string {
  if (privacy === "private") return "Only me";
  if (privacy === LINK_PRIVACY) return "Secret link";
  if (privacy === "group") return groupName || "Group";
  return "Public";
}

/**
 * The one-line summary of a paste's settings on phones, e.g. "YAML · Only me · No collection".
 * The language is left out for Markdown, checklists and diagrams (they have none to pick),
 * privacy when the user can't change it, and the collection when there's no picker.
 */
export function settingsSummary(s: {
  mode: EditorMode;
  language: string;
  privacy: string;
  groupName?: string | null;
  showPrivacy?: boolean;
  collectionName?: string | null;
  showCollection?: boolean;
}): string {
  const parts: string[] = [];
  if (s.mode === "code") parts.push(languageLabel(s.language));
  if (s.showPrivacy !== false) parts.push(privacyLabel(s.privacy, s.groupName));
  if (s.showCollection) parts.push(s.collectionName ?? "No collection");
  return parts.join(" · ");
}

/**
 * Whether a paste into the code editor should pick the language for you: while the editor is
 * empty (a fresh paste, whatever language was preselected) or the language is still Plain Text.
 * A language the user picked for text that's already there is left alone.
 */
export function shouldDetectLanguage(contentBefore: string, language: string): boolean {
  return !contentBefore.trim() || language === "plaintext";
}
