import { Decoration, EditorView, RangeSetBuilder, ViewPlugin, type DecorationSet, type ViewUpdate } from "@uiw/react-codemirror";
import { findEmbeds } from "../../lib/pasteEmbeds";

const mark = Decoration.mark({ class: "cm-paste-embed" });

function build(view: EditorView): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  for (const e of findEmbeds(view.state.doc.toString(), window.location.origin)) b.add(e.from, e.to, mark);
  return b.finish();
}

/** Highlights the paste links that show as embeds: each alone in a top-level paragraph. */
export const embedHighlight = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged) this.decorations = build(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);
