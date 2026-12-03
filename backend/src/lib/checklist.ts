// Checklist pastes: `language = "checklist"`, `content` = Markdown task lines, one per item:
//   - [ ] Buy milk
//   - [x] Done thing

export const CHECKLIST_LANGUAGE = "checklist";
export const MAX_CHECKLIST_ITEMS = 500;
export const MAX_CHECKLIST_ITEM_LENGTH = 500;
export const MAX_CHECKLIST_BYTES = 100_000;

export interface ChecklistItem {
  checked: boolean;
  text: string;
}

const LINE = /^- \[( |x|X)\] (.*)$/;

export function isChecklist(language: string | null | undefined): boolean {
  return language === CHECKLIST_LANGUAGE;
}

/** The items in `content`, or null if any non-blank line isn't a task line. */
export function parseChecklist(content: string): ChecklistItem[] | null {
  const items: ChecklistItem[] = [];
  for (const raw of content.replace(/\r\n?/g, "\n").split("\n")) {
    if (!raw.trim()) continue;
    const m = LINE.exec(raw);
    if (!m) return null;
    items.push({ checked: m[1] !== " ", text: m[2].trim() });
  }
  return items;
}

export function serializeChecklist(items: ChecklistItem[]): string {
  return items.map((i) => `- [${i.checked ? "x" : " "}] ${i.text}`).join("\n");
}

export type ChecklistResult =
  | { ok: true; items: ChecklistItem[]; content: string; text: string }
  | { ok: false; error: string };

/** Validates a checklist and returns its normalised content and searchable text. */
export function validateChecklist(content: unknown): ChecklistResult {
  if (typeof content !== "string" || !content.trim()) return { ok: false, error: "content is required" };
  if (Buffer.byteLength(content, "utf8") > MAX_CHECKLIST_BYTES) {
    return { ok: false, error: "Checklist is too large (max 100 KB)" };
  }
  const items = parseChecklist(content);
  if (!items) return { ok: false, error: "Each line of a checklist must look like \"- [ ] item\" or \"- [x] item\"" };
  if (items.length === 0) return { ok: false, error: "A checklist needs at least one item" };
  if (items.length > MAX_CHECKLIST_ITEMS) {
    return { ok: false, error: `A checklist can have at most ${MAX_CHECKLIST_ITEMS} items` };
  }
  for (const i of items) {
    if (!i.text) return { ok: false, error: "Checklist items can't be empty" };
    if (i.text.length > MAX_CHECKLIST_ITEM_LENGTH) {
      return { ok: false, error: `Checklist items can be at most ${MAX_CHECKLIST_ITEM_LENGTH} characters` };
    }
  }
  return { ok: true, items, content: serializeChecklist(items), text: items.map((i) => i.text).join("\n") };
}

/** Numbered lines for showing a checklist to a person or to Claude: "1. [x] Buy milk". */
export function renderChecklist(items: ChecklistItem[]): string {
  return items.map((i, n) => `${n + 1}. [${i.checked ? "x" : " "}] ${i.text}`).join("\n");
}

export function checklistProgress(items: ChecklistItem[]): string {
  return `${items.filter((i) => i.checked).length} of ${items.length} done`;
}

/**
 * Find one item by its 1-based number or by its text. Text matches exactly first, then ignoring
 * case, then as a unique case-insensitive substring, so "rate-limit forwarding" finds
 * "Rate-limit forwarding per account". Several matches is an error, never a guess.
 */
export function findChecklistItem(items: ChecklistItem[], ref: unknown): { ok: true; index: number } | { ok: false; error: string } {
  if (typeof ref === "number") {
    if (!Number.isInteger(ref) || ref < 1 || ref > items.length) {
      return { ok: false, error: `There is no item ${ref} (the list has ${items.length})` };
    }
    return { ok: true, index: ref - 1 };
  }
  if (typeof ref !== "string" || !ref.trim()) return { ok: false, error: "Each item must be a number or some of its text" };
  const want = ref.trim();
  const lower = want.toLowerCase();
  const passes: ((t: string) => boolean)[] = [
    (t) => t === want,
    (t) => t.toLowerCase() === lower,
    (t) => t.toLowerCase().includes(lower),
  ];
  for (const pass of passes) {
    const hits = items.flatMap((i, n) => (pass(i.text) ? [n] : []));
    if (hits.length === 1) return { ok: true, index: hits[0] };
    if (hits.length > 1) {
      return { ok: false, error: `"${want}" matches several items: ${hits.map((n) => `${n + 1}. ${items[n].text}`).join("; ")}. Use the item number.` };
    }
  }
  return { ok: false, error: `No item matches "${want}"` };
}
