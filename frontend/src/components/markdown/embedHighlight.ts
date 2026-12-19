import { Decoration, EditorView, RangeSetBuilder, ViewPlugin, type DecorationSet, type ViewUpdate } from "@uiw/react-codemirror";
import { findEmbeds } from "../../lib/pasteEmbeds";

const mark = Decoration.mark({ class: "cm-paste-embed" });
const REBUILD_MS = 200;

function build(view: EditorView): DecorationSet {
  const text = view.state.doc.toString();
  if (!text.includes("/docs/")) return Decoration.none;
  const b = new RangeSetBuilder<Decoration>();
  for (const e of findEmbeds(text, window.location.origin)) b.add(e.from, e.to, mark);
  return b.finish();
}

/**
 * Highlights the paste links that show as embeds: each alone in a top-level paragraph.
 * While typing, the marks move with the text and are worked out again `REBUILD_MS` after the last change.
 */
export const embedHighlight = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    timer: ReturnType<typeof setTimeout> | undefined;
    constructor(readonly view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      if (!u.docChanged) return;
      this.decorations = this.decorations.map(u.changes);
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.decorations = build(this.view);
        this.view.dispatch({});
      }, REBUILD_MS);
    }
    destroy() {
      clearTimeout(this.timer);
    }
  },
  { decorations: (v) => v.decorations },
);
