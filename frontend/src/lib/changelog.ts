/**
 * The "What's new" page (/whats-new). Add an entry here whenever a feature ships:
 * put it at the top, with the date it reached production (YYYY-MM-DD).
 * The page groups entries by date, newest first, so order within the file
 * only matters for entries that share a date (first listed shows first).
 */
export type ChangeKind = "new" | "improved" | "fixed";

export interface ChangelogEntry {
  date: string; // YYYY-MM-DD
  kind: ChangeKind;
  title: string;
  description: string;
  /** Optional in-app link to try the feature. */
  link?: { to: string; label: string };
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    date: "2026-12-25",
    kind: "new",
    title: "Secret links that close by themselves",
    description:
      "Pick Secret link under who can see a new paste and set how many days it stays open. Anyone with the link can read the paste, no account needed. After that they see only its title and can send you a request; it shows in your notifications, and you can open the same link again for as many days as you like. Any private paste can get one with the key button above it.",
    link: { to: "/new", label: "Try it" },
  },
  {
    date: "2026-12-20",
    kind: "new",
    title: "Tips as you go",
    description:
      "Clippr now points out things that are easy to miss, right next to them, a little at a time: the paste kinds, Block mode and Preview in Markdown, Full screen, sheet formulas and tabs, the diagram toolbar, History, Board view and more. Only one tip at a time, each shown once. Turn them off, or see them all again, in Settings → Appearance and editor.",
    link: { to: "/settings?section=appearance", label: "Tip settings" },
  },
  {
    date: "2026-12-20",
    kind: "improved",
    title: "A tidier sidebar",
    description: "The sidebar now has three groups: Pastes (New Paste, Search, Activities, Library, Collections), Tools (Daily Planner and Mux) and Account.",
    link: { to: "/planner", label: "Open it" },
  },
  {
    date: "2026-12-20",
    kind: "fixed",
    title: "Signing out forgets what you opened",
    description:
      "Signing out (or in as someone else) now clears the pastes the app had loaded, so the next person on a shared browser can't see them without signing in.",
  },
  {
    date: "2026-12-20",
    kind: "new",
    title: "Pastes inside a Markdown paste",
    description:
      "Put a link to any of your pastes on its own line in a Markdown paste and it shows right there: code, checklists, sheets and diagrams, always the latest version, with a link to open it. You can tick an embedded checklist right there. Add one from the / menu in Block mode or the Embed paste button in Normal mode. People who can't see the embedded paste get a locked box instead.",
    link: { to: "/new", label: "Try it" },
  },
  {
    date: "2026-12-20",
    kind: "fixed",
    title: "Ctrl/⌘+K makes a link in Markdown",
    description:
      "Pressing Ctrl+K (⌘K on a Mac) in the Markdown editor, in Normal or Block mode, makes a link again without also opening the command palette. Everywhere else it still opens the palette.",
  },
  {
    date: "2026-12-19",
    kind: "fixed",
    title: "Bullets and numbers in Markdown lists",
    description:
      "Lists in Markdown pastes show their bullets and numbers again, nested lists get hollow bullets, and to-do items show just their checkbox.",
  },
  {
    date: "2026-12-19",
    kind: "new",
    title: "Block editing for Markdown",
    description:
      "Markdown pastes now have a Block mode next to Normal: your page shows as blocks you click to edit. Type / in an empty block to make it a heading, list, to-do, quote, code block, table or divider, press Enter for a new block, and drag the handle (or Alt+↑/↓) to move one. It's the same Markdown underneath, so you can switch back any time, and your choice is remembered.",
    link: { to: "/new", label: "Try it" },
  },
  {
    date: "2026-12-19",
    kind: "improved",
    title: "Daily Planner in Mux",
    description:
      "Open today's plan from the Daily Planner button in Mux without leaving your panes: add and tick tasks in a drawer on the right (a sheet on phones). The button shows how many tasks are still open. In the menu, Daily Planner now sits just above Profile.",
    link: { to: "/mux", label: "Open Mux" },
  },
  {
    date: "2026-12-19",
    kind: "improved",
    title: "Claude can use your Daily Planner",
    description:
      "Connected to clippr, Claude can read today's plan, add tasks, tick them off and tell you how earlier days went. Ask it \"what's on my planner today?\" or \"add 'call the bank' to my planner\".",
    link: { to: "/settings?section=claude", label: "Connect Claude" },
  },
  {
    date: "2026-12-19",
    kind: "new",
    title: "Daily Planner",
    description:
      "A to-do list for your day, in the menu. Tick tasks off and drag them into order. At midnight, unchecked tasks carry over to the next day, and Previous days shows how each day ended. A carried-over task asks why you're letting it go before it leaves the list.",
    link: { to: "/planner", label: "Open the planner" },
  },
  {
    date: "2026-12-18",
    kind: "improved",
    title: "Reorder checklist items",
    description:
      "While editing a checklist, drag an item by the handle on its left to move it, or press Alt+↑ / Alt+↓ in the item.",
  },
  {
    date: "2026-12-16",
    kind: "fixed",
    title: "Tidier Activities board on phones",
    description:
      "On a phone the board now shows fewer, bigger tiles, and titles end on a whole line instead of being cut through the middle or broken into a letter or two per line.",
  },
  {
    date: "2026-12-14",
    kind: "new",
    title: "See your Activities as a board",
    description:
      "Flip the List / Board switch on your Activities page to see the pastes you're busy with as tiles. The more a paste matters right now, the bigger its tile, and bigger tiles show more of the paste and the last 3 weeks of activity. The page remembers your choice.",
  },
  {
    date: "2026-12-13",
    kind: "improved",
    title: "Open a member's profile from the group",
    description: "On a group's Members page, click a member's name to open their profile.",
  },
  {
    date: "2026-12-13",
    kind: "improved",
    title: "Your profile is in the sidebar",
    description: "A new Profile link in the sidebar (under More on phones) opens your public profile, where you pin and order the pastes others see first.",
  },
  {
    date: "2026-12-13",
    kind: "new",
    title: "Profile pages you can search, and pins to show off",
    description:
      "Anyone's profile now lists their pastes with a search box and a kind filter on the side. Pin up to 6 of your public or group pastes to the top of your profile and set their order: open View public profile on your Activities page. Teammates also see the group pastes you share with them, marked with the group's name; private pastes never show.",
  },
  {
    date: "2026-12-11",
    kind: "improved",
    title: "A tidier action bar on pastes",
    description:
      "The row of buttons above a paste is now one compact bar of icons, grouped into copy, export, keep (send, save, pin, history) and manage (move, delete). Hover or focus an icon to see what it does. Edit has its own button on the right.",
  },
  {
    date: "2026-12-10",
    kind: "new",
    title: "Formatting bar for Markdown",
    description:
      "Markdown pastes have a formatting bar above the editor: headings, bold, italic, strikethrough, code, links, bulleted, numbered and check lists, quotes, code blocks, tables and dividers. Select text and click to format it, or click again to undo the format. Shortcuts work too: Ctrl/⌘+B, I, K and E. It's in Mux when you edit a Markdown paste as well.",
    link: { to: "/new", label: "Write some Markdown" },
  },
  {
    date: "2026-12-10",
    kind: "new",
    title: "Export Markdown to PDF and Word",
    description:
      "A Markdown paste has Export PDF and Export Word buttons on its page and in the Mux pane menu. Word export saves a .docx file that keeps headings, lists, tables, code and links. PDF export opens your browser's print dialog with a clean layout; choose Save as PDF there. In the Android app, only Word export is available for now.",
  },
  {
    date: "2026-12-09",
    kind: "new",
    title: "Create pastes from Mux",
    description:
      "Mux can make new pastes now, not just open ones you already have. Click + New paste in the toolbar, in an empty pane, or at the bottom of the Add a paste dialog. Pick the kind (code, notes, checklist, sheet or diagram), a title and who can see it. The paste opens in a pane, ready to edit.",
    link: { to: "/mux", label: "Open Mux" },
  },
  {
    date: "2026-12-07",
    kind: "new",
    title: "Tabs in sheets",
    description:
      "A sheet can have several tabs, like Excel or Google Sheets. Click + under the grid to add one, double-click a tab to rename it, and use its ⋯ menu to move or delete it (undo works for all of these). You can edit cells right on the page in any tab. Copy and Download CSV use the tab you're looking at, and the address remembers the tab so you can link to it. Formulas use cells in their own tab for now.",
    link: { to: "/new", label: "Make a sheet" },
  },
  {
    date: "2026-12-07",
    kind: "improved",
    title: "New paste from inside a collection",
    description:
      "A collection's page has a New paste button. It opens the editor with that collection already picked, and for a group collection the paste is set to that group, so it's filed there when you save.",
    link: { to: "/collections", label: "Open your collections" },
  },
  {
    date: "2026-12-05",
    kind: "new",
    title: "Filter your lists",
    description:
      "Library, Activities, Search, collections, group pages and profiles have a filter button (the funnel next to the search box) that opens a card of filters: show only code, Markdown, diagrams, checklists or sheets, only public, group or private pastes, or one group's pastes. On a group page you can also filter by author, and Collections and Groups filter by group and by your role. Filters stay in the address, so a filtered list can be shared.",
    link: { to: "/library", label: "Open your Library" },
  },
  {
    date: "2026-12-05",
    kind: "improved",
    title: "Full screen for pastes, and pages line up",
    description:
      "New and Edit paste have a Full screen button, and every paste has Fit screen, so diagrams, sheets and long code get the whole window (Esc to leave). Collections, Groups and pastes now use the same width as Search, Activities, Library and Settings.",
    link: { to: "/new", label: "New paste" },
  },
  {
    date: "2026-12-05",
    kind: "improved",
    title: "A tidier Settings page",
    description:
      "Settings now has a menu on the left (a row of tabs on phones) and shows one section at a time: Profile, Password, Appearance and editor, Connect Claude, and Account. You can also pick your colour theme there.",
    link: { to: "/settings", label: "Open Settings" },
  },
  {
    date: "2026-12-05",
    kind: "improved",
    title: "Sheets on the home page",
    description:
      "The home page now shows sheet pastes, with a small working budget: change a cost and the total recalculates with the same formulas sheets use.",
    link: { to: "/", label: "See the home page" },
  },
  {
    date: "2026-12-04",
    kind: "improved",
    title: "See the last 3 weeks of each paste on Activities",
    description:
      "The importance bars on Activities are now an activity strip: one bar per day for the last 3 weeks (3 days a bar on phones), darker on days you worked on the paste, with an amber dot on days someone else edited or commented. Hover or tap it to see your busiest day and what happened.",
    link: { to: "/focus", label: "Open Activities" },
  },
  {
    date: "2026-12-04",
    kind: "improved",
    title: "Long lists load as you go",
    description:
      "Collections, group pastes and members, invites and join requests, comments, version history, shares, notifications, trending, profiles, API tokens and Activities now load a page at a time with a Load more button, so big teams and busy pastes open quickly. A link to a comment further down a long discussion still jumps straight to it.",
  },
  {
    date: "2026-12-04",
    kind: "improved",
    title: "Unread and Shared with me are one tab, and new shares show a badge",
    description:
      "In the Library, pastes people sent or shared privately with you that you haven't opened now sit at the top of Shared with me, each marked Unread. A private share now lights up the Library badge too, until you open it. The tab shows how many are waiting, and the Library link takes you straight there while any are.",
    link: { to: "/library?view=shared", label: "Open Shared with me" },
  },
  {
    date: "2026-12-04",
    kind: "improved",
    title: "My Pastes is now Activities; all your pastes are in the Library",
    description:
      "The page that ranks what you and your teammates worked on lately is now called Activities, with Focus and Team activity tabs. Pinned pastes still lead the Focus tab. The list of every paste you own moved to the Library's All tab, newest change first, with the pastes you saved kept on top.",
    link: { to: "/library", label: "Open the Library" },
  },
  {
    date: "2026-12-04",
    kind: "improved",
    title: "See the sum of selected cells in sheets",
    description:
      "Select a few cells in a sheet and a bar under it shows their sum, average, min, max and count, like in Google Sheets. Click a figure to copy it. Click a column letter or row number to select the whole column or row, which also works on phones (Shift+click selects several).",
  },
  {
    date: "2026-12-04",
    kind: "new",
    title: "Sheets: spreadsheets in a paste",
    description:
      "Pick Sheet on the New Paste page for a small spreadsheet: type into cells, move around with the arrow keys, Tab and Enter, and paste blocks of cells straight from Excel or Google Sheets, or import a CSV file (pick one or drop it on the sheet). Formulas work too, like =SUM(B2:B9), AVERAGE, MIN, MAX, COUNT, ROUND, ABS and maths such as =B2*C2. Add, remove and sort rows and columns, and mark the first row as a header. Anyone who can edit the paste can change cells right on its page, and changes save as you go without overwriting a teammate's edits. Copy the cells, download them as CSV, or ask Claude to make or update a sheet for you.",
    link: { to: "/new", label: "New paste" },
  },
  {
    date: "2026-12-04",
    kind: "improved",
    title: "Latest updates on the home page",
    description:
      "The home page now shows the latest update at the top, with a link to this page. It also says plainly that pastes aren't encrypted, so keep passwords and keys out of them.",
    link: { to: "/", label: "Home page" },
  },
  {
    date: "2026-12-04",
    kind: "improved",
    title: "A cleaner New Paste page",
    description:
      "Pick Code, Markdown, Checklist or Diagram from named tabs at the top, next to Save. The title, language, who can see it and collection now sit together above a taller editor; on phones they fold into one line that opens a settings sheet. Pasting into an empty editor now picks the language even when your default is set to something else. Jump back in and Recent moved under the editor, and the edit page uses the same layout.",
    link: { to: "/new", label: "New paste" },
  },
  {
    date: "2026-12-04",
    kind: "new",
    title: "Library: Shared with me and Saved in one place",
    description:
      "Pastes people send you, pastes shared privately with you, and pastes you save are now one list, with tabs for All, Unread, Shared with me and Saved. Each paste shows how it reached you and the sender's message, and you can save it straight from the list. Unread pastes stay unread until you open them (or press Mark all read), and privately shared pastes now show up too.",
    link: { to: "/library", label: "Open Library" },
  },
  {
    date: "2026-12-04",
    kind: "improved",
    title: "See what's behind a paste's importance",
    description:
      "On My Pastes, hover over (or tap) a paste's importance bars to see the activity behind them: when you opened or edited it, and when teammates edited, commented on it or mentioned you. The list also refreshes as soon as you come back to it.",
    link: { to: "/focus", label: "Open My Pastes" },
  },
  {
    date: "2026-12-04",
    kind: "improved",
    title: "Mux panes count only when you use them",
    description:
      "A paste sitting in a Mux pane no longer moves up your Focus list just because Mux is open. It counts once you click, scroll or type in the pane, the same as opening the paste, at most once every 30 minutes.",
    link: { to: "/mux", label: "Open Mux" },
  },
  {
    date: "2026-12-04",
    kind: "new",
    title: "My Pastes now shows what matters right now",
    description:
      "My Pastes opens on a new Focus tab: the pastes you keep coming back to, ranked by what you and your teammates did lately, with bars that fade a step every few quiet days. Pin a paste for today, a week, or until you unpin it; a dot shows when a teammate changed it since you last looked. All, Pinned and Team activity tabs sit alongside, and a \"Jump back in\" row above the editor takes you straight back.",
    link: { to: "/focus", label: "Open My Pastes" },
  },
  {
    date: "2026-12-03",
    kind: "improved",
    title: "Simpler comments",
    description:
      "Long comments show a three-line preview; click one to read it all. Threads no longer need resolving: every comment stays visible, and @claude requests show \"Claude replied\" once Claude has answered.",
  },
  {
    date: "2026-12-03",
    kind: "improved",
    title: "Reply notifications",
    description:
      "Get a notification whenever someone replies in a comment thread you've written in, including when Claude replies to your @claude request. It takes you straight to the reply.",
  },
  {
    date: "2026-12-03",
    kind: "improved",
    title: "Claude picks up @claude comments",
    description:
      "Write @claude in a comment and Claude replies to it the next time you chat with Claude (with clippr connected), using your own Claude.",
  },
  {
    date: "2026-12-03",
    kind: "improved",
    title: "Homepage: Clippr works with Claude",
    description:
      "The homepage now shows what Clippr can do with Claude: connect it to Claude.ai or Claude Code, give Claude a memory, and leave @claude requests in comments.",
    link: { to: "/settings?section=claude", label: "Connect Claude" },
  },
  {
    date: "2026-12-03",
    kind: "new",
    title: "Group memory",
    description:
      "Each group can now have a shared memory vault. Claude saves team knowledge there (conventions, architecture, how-tos), and every member's Claude can read and update it. Your personal memory stays private.",
    link: { to: "/groups", label: "Open Groups" },
  },
  {
    date: "2026-12-03",
    kind: "new",
    title: "Comments",
    description:
      "Discuss a paste right under it: reply in threads, @mention people to notify them, and resolve threads when they're done. Write \"@claude …\" to leave Claude a request it can pick up, do, and reply to.",
  },
  {
    date: "2026-12-03",
    kind: "new",
    title: "Version history",
    description:
      "Every paste keeps its recent versions. Open History on a paste to see who changed what, line by line, and restore an older version. Claude can answer \"what changed since Monday?\" too.",
  },
  {
    date: "2026-12-03",
    kind: "new",
    title: "Decision logs",
    description:
      "Claude keeps a log of what you decided and why, one paste per project, newest first. Keep it private or share it with a group, and ask Claude \"why did we choose X?\" later.",
  },
  {
    date: "2026-12-03",
    kind: "new",
    title: "What's new",
    description: "This page: every feature we ship, newest first.",
  },
  {
    date: "2026-12-03",
    kind: "new",
    title: "Claude inbox",
    description:
      "Hand things between devices and Claude sessions: ask Claude to send something to your inbox, then pick it up from another device or Claude Code.",
  },
  {
    date: "2026-12-03",
    kind: "new",
    title: "Share pastes from Claude",
    description:
      "Claude can send or share a paste with other clippr users, and tell you what people have sent you.",
  },
  {
    date: "2026-12-03",
    kind: "new",
    title: "Groups in Claude",
    description: "Ask Claude what's new in one of your groups; it lists recent group pastes and can read them.",
  },
  {
    date: "2026-12-03",
    kind: "new",
    title: "Checklists in Claude",
    description: "Claude can tick items on your checklists and add follow-up tasks as it works.",
  },
  {
    date: "2026-12-03",
    kind: "new",
    title: "Diagrams from Claude",
    description: "Describe boxes and arrows and Claude draws an editable diagram paste, laid out for you.",
  },
  {
    date: "2026-12-02",
    kind: "improved",
    title: "Memory topics",
    description:
      "The memory index shows an overview of topics for large vaults, filters by topic, and matches topics regardless of case or punctuation.",
  },
  {
    date: "2026-12-02",
    kind: "new",
    title: "Connect Claude",
    description:
      "clippr is now an MCP server: connect Claude with an API token or OAuth and use clippr as its long-term memory vault, search and pastebin.",
    link: { to: "/settings?section=claude", label: "Connect in Settings" },
  },
  {
    date: "2026-12-02",
    kind: "new",
    title: "Live refresh and who's editing",
    description:
      "Open pastes update by themselves when someone else saves, and you can see who else is editing right now.",
  },
  {
    date: "2026-12-01",
    kind: "new",
    title: "Group members can edit group pastes",
    description: "Anyone in a group can now edit the title and content of the group's pastes.",
  },
  {
    date: "2026-12-01",
    kind: "new",
    title: "Android app",
    description: "clippr as an Android app, with native file saving, clipboard and pull-to-refresh.",
  },
  {
    date: "2026-11-27",
    kind: "improved",
    title: "Mux pane menu",
    description: "Each Mux pane has a \"More actions\" menu.",
    link: { to: "/mux", label: "Open Mux" },
  },
  {
    date: "2026-11-27",
    kind: "new",
    title: "Collections",
    description: "Folders for pastes, personal or shared with a group.",
    link: { to: "/collections", label: "Open Collections" },
  },
  {
    date: "2026-11-25",
    kind: "new",
    title: "Markdown pastes",
    description: "Markdown is its own paste type, with Write and Preview tabs.",
    link: { to: "/new", label: "New paste" },
  },
  {
    date: "2026-11-24",
    kind: "improved",
    title: "Save more pastes",
    description: "Save your own pastes and private pastes shared with you.",
    link: { to: "/saved", label: "Open Saved" },
  },
  {
    date: "2026-11-24",
    kind: "new",
    title: "Colour themes",
    description: "Pick from a set of dark and light colour themes with the palette menu.",
  },
  {
    date: "2026-11-22",
    kind: "new",
    title: "Checklist pastes",
    description: "To-do lists you can tick straight from view mode, without editing.",
    link: { to: "/new", label: "New paste" },
  },
  {
    date: "2026-11-22",
    kind: "improved",
    title: "Search and trending together",
    description: "One Search page with trending pastes underneath, and rank badges for the top three.",
    link: { to: "/search", label: "Open Search" },
  },
  {
    date: "2026-11-21",
    kind: "improved",
    title: "Home page redesign",
    description: "A new home page, a collapsible sidebar and a less crowded phone nav.",
  },
  {
    date: "2026-11-21",
    kind: "improved",
    title: "Full-width editors",
    description: "New and edit pages use the full width, with a sticky Save header.",
  },
  {
    date: "2026-11-21",
    kind: "new",
    title: "Diagram pastes",
    description: "Draw diagrams with Excalidraw and save them as pastes.",
    link: { to: "/new", label: "New paste" },
  },
  {
    date: "2026-11-20",
    kind: "improved",
    title: "Mux: split left and minimum pane size",
    description: "Split a pane to the left, and panes can't be squeezed below a usable size.",
  },
  {
    date: "2026-11-19",
    kind: "new",
    title: "Mux panel",
    description: "tmux-style split panes: view and edit several pastes side by side.",
    link: { to: "/mux", label: "Open Mux" },
  },
  {
    date: "2026-11-19",
    kind: "improved",
    title: "Faster hosting",
    description: "clippr moved to Vercel with a Turso database close to its servers.",
  },
  {
    date: "2026-05-23",
    kind: "new",
    title: "Link previews",
    description: "Pastes and group invite links show a rich preview when shared in chat apps.",
  },
  {
    date: "2026-05-21",
    kind: "new",
    title: "Code editor upgrade",
    description:
      "A CodeMirror editor with vim mode, automatic language detection, a copy button, hotkeys and recent pastes.",
  },
  {
    date: "2026-05-21",
    kind: "new",
    title: "Trending pastes",
    description: "See which public pastes are getting the most views.",
  },
  {
    date: "2026-05-21",
    kind: "new",
    title: "Light theme and paste defaults",
    description: "A light theme, and default language and privacy for new pastes.",
  },
  {
    date: "2026-05-19",
    kind: "new",
    title: "Saved pastes",
    description: "Bookmark pastes to find them again later.",
  },
  {
    date: "2026-05-19",
    kind: "new",
    title: "Groups and invites",
    description: "Groups with handle-based invites and join requests.",
    link: { to: "/groups", label: "Open Groups" },
  },
  {
    date: "2026-05-19",
    kind: "new",
    title: "Send pastes",
    description: "Send a paste to someone with a message; it shows up in their Shared list.",
  },
  {
    date: "2026-05-18",
    kind: "new",
    title: "clippr launches",
    description: "Pastes with syntax highlighting, public, group or private, with full-text search.",
  },
];

export interface ChangelogDay {
  date: string;
  entries: ChangelogEntry[];
}

/** Entries grouped by date, newest date first; entries keep their listed order within a day. */
export function groupByDate(entries: ChangelogEntry[]): ChangelogDay[] {
  const byDate = new Map<string, ChangelogEntry[]>();
  for (const e of entries) {
    const list = byDate.get(e.date);
    if (list) list.push(e);
    else byDate.set(e.date, [e]);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([date, entries]) => ({ date, entries }));
}

/** "3 December 2026" for a YYYY-MM-DD date, independent of the viewer's time zone. */
export function formatChangelogDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}
