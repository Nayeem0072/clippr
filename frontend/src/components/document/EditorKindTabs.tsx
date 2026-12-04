import type { EditorMode } from "./DocEditor";

const KINDS: { mode: EditorMode; label: string; short: string }[] = [
  { mode: "code", label: "Code", short: "Code" },
  { mode: "markdown", label: "Markdown", short: "Notes" },
  { mode: "checklist", label: "Checklist", short: "Checklist" },
  { mode: "sheet", label: "Sheet", short: "Sheet" },
  { mode: "diagram", label: "Diagram", short: "Diagram" },
];

/** Named tabs that pick what kind of paste you're writing (new pastes only; a kind is fixed after). */
export function EditorKindTabs({ mode, onChange }: { mode: EditorMode; onChange: (m: EditorMode) => void }) {
  return (
    <div role="tablist" aria-label="Kind of paste" className="editor-kind-tabs">
      {KINDS.map((k) => (
        <button
          key={k.mode}
          type="button"
          role="tab"
          aria-selected={mode === k.mode}
          className={`editor-kind-tab${mode === k.mode ? " active" : ""}`}
          onClick={() => mode !== k.mode && onChange(k.mode)}
        >
          <span className="editor-kind-long">{k.label}</span>
          <span className="editor-kind-short" aria-hidden="true">{k.short}</span>
        </button>
      ))}
    </div>
  );
}
