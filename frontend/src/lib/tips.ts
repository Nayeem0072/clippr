/**
 * Feature tips: short cards that point out what a user might miss, a little at a time. A page asks
 * for the tips that fit what is on screen (`usePageTip`), an action asks for one when it succeeds
 * (`requestTip`), and `pickTip` decides whether it shows. Each tip shows once, one at a time, and
 * page tips wait `TIP_GAP_MS` after the last tip. A tip with a `target` sits next to that element
 * and highlights it; a page tip whose target is not on screen is skipped, not used up.
 */
export interface Tip {
  id: string;
  title: string;
  body: string;
  /**
   * "page": asked for while a page shows, hidden when the page or its target goes. "action": after
   * the user does something, shown until dismissed. While an action tip is up, no page tip shows.
   */
  kind: "page" | "action";
  /** CSS selector of the element the tip points at; the first visible match is used. */
  target?: string;
  link?: { to: string; label: string };
  /** Shown only after these tips have been shown. */
  after?: string[];
  desktopOnly?: boolean;
}

export const TIPS: Tip[] = [
  // New / edit paste
  { id: "kinds", kind: "page", target: '[aria-label="Kind of paste"]', title: "Not just code",
    body: "A paste can also be Markdown notes, a checklist, a sheet or a diagram. Pick one before you start." },
  { id: "privacy", kind: "page", target: '.paste-settings [aria-label="Who can see it"], [aria-label^="Paste settings:"]',
    title: "Who can see it",
    body: "Choose public, only you, or a group for each paste here. To start every new paste that way, use Make these my defaults." },
  { id: "fullscreen", kind: "page", target: ".fullscreen-toggle", title: "Room to work",
    body: "Full screen gives the editor the whole window. Press Esc to come back." },
  { id: "md-preview", kind: "page", target: '[aria-label="Markdown editor"]', title: "See it formatted",
    body: "Switch to Preview to see your notes as others will, then back to Write." },
  { id: "md-blocks", kind: "page", target: '[aria-label="Editing mode"]', title: "Edit in blocks",
    body: "Block mode edits one paragraph, heading or list item at a time. Drag blocks to reorder them, or type / for headings, lists and more." },
  { id: "md-embed", kind: "page", target: '[aria-label="Embed paste"]', title: "A paste inside your notes",
    body: "Embed shows another paste, like a checklist or a sheet, right inside these notes, always up to date." },
  { id: "sheet-import", kind: "page", target: '.sheet-tool[title^="Replace the sheet"]', title: "Start from a file",
    body: "Import a CSV, or drop one on the grid. Cells copied from Excel or Google Sheets paste straight in." },
  { id: "sheet-formulas", kind: "page", target: ".sheet-bar-input", title: "Formulas work",
    body: "Start a cell with = for a formula, like =SUM(A1:A10). Select some cells to see their total and average under the grid." },
  { id: "sheet-tabs", kind: "page", target: '[aria-label="Add a tab"]', title: "More than one tab",
    body: "Add tabs to keep several sheets in one paste. Double-click a tab to rename it." },
  { id: "diagram-tools", kind: "page", target: '[aria-label="Show toolbar"]', title: "Your drawing tools",
    body: "Shapes, arrows and text are tucked away here. Open the toolbar to start drawing." },

  // Viewing a paste
  { id: "doc-link", kind: "page", target: '[aria-label="Secret link"]', title: "Show it to anyone",
    body: "A secret link lets people without an account read this private paste for as many days as you choose." },
  { id: "doc-history", kind: "page", target: '[aria-label="History"]', title: "Nothing is lost",
    body: "History keeps every version of this paste. Compare any two, or bring an old one back." },
  { id: "doc-pin", kind: "page", target: '[aria-label$=" to Focus"]', title: "Keep it close",
    body: "Pin this paste to the top of Activities, for today or until you unpin it." },
  { id: "doc-save", kind: "page", target: '[aria-label="Save"]', title: "Save it for later",
    body: "Saving puts someone else's paste in your Library, so you can find it again." },
  { id: "doc-check", kind: "page", target: ".checklist-view", title: "Tick as you go",
    body: "Tick items right here, no need to open Edit. Everyone who can edit this paste can tick them too." },
  { id: "doc-cells", kind: "page", target: ".sheet-bar", title: "Change cells in place",
    body: "Double-click a cell, or just start typing, to change it without opening Edit. It saves as you go." },
  { id: "doc-fit", kind: "page", target: ".fullscreen-toggle", title: "Read it bigger",
    body: "Fit screen spreads this paste across the whole window." },

  // Lists
  { id: "activities-board", kind: "page", target: '[aria-label="Board view"]', title: "See it as a board",
    body: "Board view shows your pastes as tiles sized by how busy they are, with a preview of each." },
  { id: "activities-team", kind: "page", target: '[data-tour="tab-team"]', title: "What your team is up to",
    body: "Team activity lists pastes your teammates edited or commented on lately." },
  { id: "library-shared", kind: "page", target: '[data-tour="tab-shared"]', title: "Sent to you",
    body: "Pastes people send or share with you land here, marked Unread until you open them." },
  { id: "search-filter", kind: "page", target: ".filter-pop-btn", title: "Narrow it down",
    body: "Filter by kind of paste, who can see it, or group." },
  { id: "mux-split", kind: "page", target: ".mux-toolbar .mux-desktop-only button", desktopOnly: true, title: "Side by side",
    body: "Split the selected pane to open another paste next to it. Drag the line between panes to resize them." },
  { id: "mux-planner", kind: "page", target: '.mux-toolbar [aria-label^="Daily Planner"]', title: "Your day, alongside",
    body: "Open today's planner over your panes without leaving Mux." },

  // Anywhere
  { id: "command-palette", kind: "page", after: ["kinds"], desktopOnly: true, title: "Jump anywhere",
    body: "Press Ctrl K (⌘ K on a Mac) to find any paste or page from anywhere." },
  { id: "connect-claude", kind: "page", after: ["doc-history"], title: "Connect Claude",
    body: "Let Claude save notes, read and write your pastes, and answer @claude comments.",
    link: { to: "/settings?section=claude", label: "Set it up" } },

  // After an action
  { id: "comment", kind: "action", title: "Ask Claude in a comment",
    body: "Write @claude in a comment to ask your Claude to do something with this paste. It replies next time you connect it." },
  { id: "group-created", kind: "action", target: 'a[href$="/invites"]', title: "Bring people in",
    body: "Open Invites to make a link your team can join with." },
  { id: "planner-task", kind: "action", title: "Nothing gets lost",
    body: "A task you don't finish today moves to tomorrow by itself. Past days are under Previous days." },
];

/** The tips for a paste editor of this kind, most useful first. */
export function editorTips(kind: "code" | "markdown" | "checklist" | "sheet" | "diagram"): string[] {
  if (kind === "markdown") return ["md-blocks", "md-preview", "fullscreen", "md-embed"];
  if (kind === "sheet") return ["sheet-formulas", "fullscreen", "sheet-import", "sheet-tabs"];
  if (kind === "diagram") return ["diagram-tools", "fullscreen"];
  return [];
}

export const TIP_GAP_MS = 90_000;

export interface TipState {
  off?: boolean;
  seen: string[];
  /** When the last tip was shown, in ms. */
  last?: number;
}

export interface TipContext {
  state: TipState;
  /** The tip on screen now, if any. */
  current: Tip | null;
  now: number;
  mobile: boolean;
}

/** The tip to show for a request, or null. */
export function pickTip(id: string, { state, current, now, mobile }: TipContext): Tip | null {
  const tip = TIPS.find((t) => t.id === id);
  if (!tip || state.off || state.seen.includes(id)) return null;
  if (tip.desktopOnly && mobile) return null;
  if (tip.after?.some((a) => !state.seen.includes(a))) return null;
  if (tip.kind === "page") {
    if (current) return null;
    if (state.last !== undefined && now - state.last < TIP_GAP_MS) return null;
  } else if (current?.kind === "action") {
    return null;
  }
  return tip;
}

const KEY = "clippr-tips";

export function loadTipState(): TipState {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { off: !!s.off, seen: Array.isArray(s.seen) ? s.seen : [], last: typeof s.last === "number" ? s.last : undefined };
  } catch {
    return { seen: [] };
  }
}

export function saveTipState(s: TipState) {
  localStorage.setItem(KEY, JSON.stringify(s));
}

let current: Tip | null = null;
let shownOn: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const subscribeTips = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const currentTip = () => current;

/** Shows the tip if `pickTip` allows it, and records it as seen. */
export function requestTip(id: string, mobile = false, path = location.pathname) {
  const state = loadTipState();
  const tip = pickTip(id, { state, current, now: Date.now(), mobile });
  if (!tip || (tip.kind === "page" && tip.target && !findTarget(tip.target))) return;
  saveTipState({ ...state, seen: [...state.seen, id], last: Date.now() });
  current = tip;
  shownOn = tip.kind === "page" ? path : null;
  emit();
}

export function dismissTip() {
  current = null;
  emit();
}

/** Hides a page tip once the user leaves the page it was shown on. */
export function leavePage(path: string) {
  if (current && shownOn !== null && shownOn !== path) dismissTip();
}

export function setTipsOff(off: boolean) {
  saveTipState({ ...loadTipState(), off });
  if (off) dismissTip();
}

export function resetTips() {
  saveTipState({ seen: [] });
}

/** The first visible element matching `selector`, or null. */
export function findTarget(selector: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(selector)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

export interface Rect { top: number; left: number; width: number; height: number }

/**
 * Where to put a card of `card` size next to `target` in a `view`-sized window: below it if it
 * fits, else above, lined up with its left edge and kept `margin` inside the window. `arrowX` is
 * the target's centre relative to the card.
 */
export function placeTip(target: Rect, card: { width: number; height: number }, view: { width: number; height: number }, gap = 10, margin = 12) {
  const below = target.top + target.height + gap;
  const fitsBelow = below + card.height <= view.height - margin;
  const top = fitsBelow || target.top - gap - card.height < margin ? below : target.top - gap - card.height;
  const left = Math.min(Math.max(target.left, margin), Math.max(margin, view.width - margin - card.width));
  const arrowX = Math.min(Math.max(target.left + target.width / 2 - left, 16), card.width - 16);
  return { top, left, arrowX, side: top === below ? "below" as const : "above" as const };
}
