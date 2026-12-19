import { useState } from "react";
import { getMarkdownMode, setMarkdownMode, type MarkdownMode } from "../../lib/pasteDefaults";

/** The Markdown editing mode, starting from (and saving to) the browser's last choice. */
export function useMarkdownMode(): [MarkdownMode, (m: MarkdownMode) => void] {
  const [mode, setMode] = useState(getMarkdownMode);
  return [mode, (m) => {
    setMarkdownMode(m);
    setMode(m);
  }];
}

/** Normal (Markdown source) / Block (Notion-style) switch for the Markdown editor. */
export function MarkdownModeToggle({ mode, onChange }: { mode: MarkdownMode; onChange: (m: MarkdownMode) => void }) {
  return (
    <div className="md-mode-toggle" role="group" aria-label="Editing mode">
      {(["normal", "block"] as const).map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={mode === m}
          className={`md-mode-btn${mode === m ? " active" : ""}`}
          onClick={() => onChange(m)}
        >
          {m === "normal" ? "Normal" : "Block"}
        </button>
      ))}
    </div>
  );
}
