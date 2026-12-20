/**
 * Feature tips: short cards that introduce Clippr a little at a time. A page asks for its tip when
 * it opens (`usePageTip`) and an action asks for one when it succeeds (`requestTip`); `pickTip`
 * decides whether it shows. Each tip shows once, one at a time, and page tips wait `TIP_GAP_MS`
 * after the last tip so a new user isn't shown everything at once.
 */
export interface Tip {
  id: string;
  title: string;
  body: string;
  /** "page": asked for when a page opens, hidden when it closes. "action": after the user does something. */
  kind: "page" | "action";
  link?: { to: string; label: string };
  /** Shown only after these tips have been shown. */
  after?: string[];
  desktopOnly?: boolean;
}

export const TIPS: Tip[] = [
  { id: "new", kind: "page", title: "Pick what you're making",
    body: "Code, Markdown, Checklist, Sheet or Diagram: choose a kind at the top. Paste code and the language is picked for you." },
  { id: "first-paste", kind: "action", title: "Your paste is saved",
    body: "Use Copy link to share it, Send to hand it to someone, or Pin to keep it at the top of Activities." },
  { id: "doc", kind: "page", after: ["first-paste"], title: "Every change is kept",
    body: "History shows each version of a paste and can bring an old one back. Comments sit under the paste." },
  { id: "command-palette", kind: "page", after: ["new", "first-paste"], desktopOnly: true, title: "Jump anywhere",
    body: "Press Ctrl K (⌘ K on a Mac) to search your pastes and pages from anywhere." },
  { id: "activities", kind: "page", title: "What you're busy with",
    body: "Pastes you open, edit or comment on rise to the top and fade when you stop. Pin the ones you want to keep here." },
  { id: "library", kind: "page", title: "Everything in one place",
    body: "Your pastes, what others shared or sent you, and pastes you saved. Shared ones stay Unread until you open them." },
  { id: "search", kind: "page", title: "Search inside pastes",
    body: "Search looks through the text of every paste you can see. The filter button narrows it by kind or who can see it." },
  { id: "collections", kind: "page", title: "Folders for pastes",
    body: "Open a paste and use Add to collection to file it. A group's collections are shared with everyone in it." },
  { id: "groups", kind: "page", title: "Work with your team",
    body: "Group pastes can be seen and edited by every member of the group. Invite people from a group's page." },
  { id: "group-created", kind: "action", title: "Bring people in",
    body: "Open Invites on this page to make a link your team can join with." },
  { id: "planner", kind: "page", title: "Plan your day",
    body: "Add what you want to get done today. Drag tasks to put them in order." },
  { id: "planner-task", kind: "action", title: "Nothing gets lost",
    body: "A task you don't finish today moves to tomorrow by itself. Past days are under Previous days." },
  { id: "mux", kind: "page", title: "Several pastes side by side",
    body: "Split the window into panes and open a paste in each. You can edit in a pane, and the layout is kept on this device." },
  { id: "comment", kind: "action", title: "Ask Claude in a comment",
    body: "Write @claude in a comment to ask your Claude to do something with this paste. It replies next time you connect it." },
  { id: "connect-claude", kind: "page", after: ["first-paste", "doc"], title: "Connect Claude",
    body: "Let Claude save notes, read and write your pastes, and handle @claude comments.",
    link: { to: "/settings?section=claude", label: "Set it up" } },
];

export const TIP_GAP_MS = 3 * 60_000;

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
  if (!tip) return;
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
