import { useRef, useState } from "react";
import { EditorView, keymap, Prec, type Extension, type ReactCodeMirrorRef } from "@uiw/react-codemirror";
import { applyFormat, type FormatAction } from "../../lib/markdownFormat";
import { insertEmbed, pasteUrl } from "../../lib/pasteEmbeds";
import { EmbedPicker } from "./EmbedPicker";
import { embedHighlight } from "./embedHighlight";

/** Applies a format action to the editor's main selection as one undoable change. */
export function formatView(view: EditorView, action: FormatAction) {
  const { from, to } = view.state.selection.main;
  const r = applyFormat(view.state.doc.toString(), from, to, action);
  view.dispatch({
    changes: { from: r.from, to: r.to, insert: r.insert },
    selection: { anchor: r.anchor, head: r.head },
    scrollIntoView: true,
    userEvent: "input.format",
  });
  view.focus();
}

const SHORTCUTS: [string, FormatAction][] = [
  ["Mod-b", "bold"],
  ["Mod-i", "italic"],
  ["Mod-k", "link"],
  ["Mod-e", "code"],
  ["Mod-Shift-x", "strike"],
  ["Mod-Shift-7", "numbered"],
  ["Mod-Shift-8", "bullet"],
];

/** Keyboard shortcuts for the Markdown editor. None with Vim on: its keys win there. */
export const markdownShortcuts = (vimMode: boolean): Extension[] =>
  vimMode
    ? []
    : [Prec.high(keymap.of(SHORTCUTS.map(([key, action]) => ({ key, run: (v: EditorView) => (formatView(v, action), true) }))))];

/** Everything the Markdown CodeEditor adds: the shortcuts and the embed-link highlight. */
export const markdownExtensions = (vimMode: boolean): Extension[] => [...markdownShortcuts(vimMode), embedHighlight];

/** Puts a link to `slug` on a paragraph of its own at the selection. */
function insertEmbedLink(view: EditorView, slug: string) {
  const { from, to } = view.state.selection.main;
  const r = insertEmbed(view.state.doc.toString(), from, to, pasteUrl(slug, window.location.origin));
  view.dispatch({
    changes: { from: r.from, to: r.to, insert: r.insert },
    selection: { anchor: r.anchor },
    scrollIntoView: true,
    userEvent: "input.embed",
  });
  view.focus();
}

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const keyLabel = (action: FormatAction) => {
  const k = SHORTCUTS.find(([, a]) => a === action)?.[0];
  return k ? ` (${k.replace("Mod", isMac ? "⌘" : "Ctrl").replace(/-/g, "+").replace(/\+([a-z])$/, (_, c: string) => "+" + c.toUpperCase())})` : "";
};

const svg = (d: React.ReactNode) => (
  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {d}
  </svg>
);
const txt = (t: string, style?: React.CSSProperties) => <span className="md-toolbar-txt" style={style} aria-hidden="true">{t}</span>;

const BUTTONS: ({ action: FormatAction; label: string; icon: React.ReactNode } | "sep")[] = [
  { action: "h1", label: "Heading 1", icon: txt("H1") },
  { action: "h2", label: "Heading 2", icon: txt("H2") },
  { action: "h3", label: "Heading 3", icon: txt("H3") },
  "sep",
  { action: "bold", label: "Bold", icon: txt("B", { fontWeight: 800 }) },
  { action: "italic", label: "Italic", icon: txt("I", { fontStyle: "italic", fontFamily: "Georgia, serif" }) },
  { action: "strike", label: "Strikethrough", icon: txt("S", { textDecoration: "line-through" }) },
  { action: "code", label: "Inline code", icon: svg(<path d="M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5" />) },
  { action: "link", label: "Link", icon: svg(<><path d="M6.5 9.5a3 3 0 004.2 0l2-2a3 3 0 00-4.2-4.2l-.8.8" /><path d="M9.5 6.5a3 3 0 00-4.2 0l-2 2a3 3 0 004.2 4.2l.8-.8" /></>) },
  "sep",
  { action: "bullet", label: "Bulleted list", icon: svg(<><path d="M6 4h8M6 8h8M6 12h8" /><circle cx="2.5" cy="4" r=".6" fill="currentColor" /><circle cx="2.5" cy="8" r=".6" fill="currentColor" /><circle cx="2.5" cy="12" r=".6" fill="currentColor" /></>) },
  { action: "numbered", label: "Numbered list", icon: svg(<><path d="M6.5 4h7.5M6.5 8h7.5M6.5 12h7.5" /><path d="M2 2.8l1-.6v3.3M1.8 9.2c.2-.6 1.9-.7 1.9.3 0 .7-1.9 1.4-1.9 2.2h2" strokeWidth="1.1" /></>) },
  { action: "task", label: "Checklist", icon: svg(<><rect x="1.5" y="2.5" width="4" height="4" rx="1" /><path d="M2.5 11l1 1 2-2.2M8 4.5h6M8 11h6" /></>) },
  { action: "quote", label: "Quote", icon: svg(<><path d="M3 3v10" strokeWidth="2" /><path d="M6.5 5h7.5M6.5 8h7.5M6.5 11h5" /></>) },
  "sep",
  { action: "codeblock", label: "Code block", icon: svg(<><rect x="1.5" y="2" width="13" height="12" rx="2" /><path d="M6 6.5L4.5 8 6 9.5M10 6.5l1.5 1.5L10 9.5" /></>) },
  { action: "table", label: "Table", icon: svg(<><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" /><path d="M1.5 6.5h13M1.5 10h13M6 6.5v7" /></>) },
  { action: "rule", label: "Divider", icon: svg(<path d="M1.5 8h13" />) },
];

/** Formatting buttons for a Markdown CodeEditor. */
export function MarkdownToolbar({ editor, compact }: { editor: React.RefObject<ReactCodeMirrorRef>; compact?: boolean }) {
  const barRef = useRef<HTMLDivElement>(null);
  const [picking, setPicking] = useState(false);

  // Arrow keys move between buttons (one tab stop for the whole bar).
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    const btns = Array.from(barRef.current?.querySelectorAll<HTMLButtonElement>("button") ?? []);
    const i = btns.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (step) next = (i + step + btns.length) % btns.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = btns.length - 1;
    if (next < 0) return;
    e.preventDefault();
    btns.forEach((b, j) => (b.tabIndex = j === next ? 0 : -1));
    btns[next].focus();
  };

  let first = true;
  return (
    <div ref={barRef} className={`md-toolbar${compact ? " compact" : ""}`} role="toolbar" aria-label="Formatting" onKeyDown={onKeyDown}>
      {BUTTONS.map((b, i) => {
        if (b === "sep") return <span key={i} className="md-toolbar-sep" aria-hidden="true" />;
        const tabIndex = first ? 0 : -1;
        first = false;
        return (
          <button
            key={b.action}
            type="button"
            className="md-toolbar-btn"
            aria-label={b.label}
            title={b.label + keyLabel(b.action)}
            tabIndex={tabIndex}
            // Keep the editor's selection: don't take focus on mouse down.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const view = editor.current?.view;
              if (view) formatView(view, b.action);
            }}
          >
            {b.icon}
          </button>
        );
      })}
      <span className="md-toolbar-sep" aria-hidden="true" />
      <button
        type="button"
        className="md-toolbar-btn md-toolbar-embed"
        aria-label="Embed paste"
        title="Embed paste"
        tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setPicking(true)}
      >
        {svg(<><rect x="1.5" y="1.5" width="13" height="13" rx="2" /><rect x="4.5" y="4.5" width="7" height="7" rx="1" /></>)}
        {!compact && <span className="md-toolbar-label" aria-hidden="true">Embed paste</span>}
      </button>
      <EmbedPicker
        open={picking}
        onPick={(slug) => {
          setPicking(false);
          const view = editor.current?.view;
          if (view) insertEmbedLink(view, slug);
        }}
        onCancel={() => {
          setPicking(false);
          editor.current?.view?.focus();
        }}
      />
    </div>
  );
}
