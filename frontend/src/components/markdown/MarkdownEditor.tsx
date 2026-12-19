import { useRef, useState } from "react";
import type { ReactCodeMirrorRef } from "@uiw/react-codemirror";
import { CodeEditor } from "../ui/CodeEditor";
import { MarkdownView } from "./MarkdownView";
import { MarkdownToolbar, markdownExtensions } from "./MarkdownToolbar";
import { BlockEditor } from "./BlockEditor";
import { MarkdownModeToggle, useMarkdownMode } from "./MarkdownModeToggle";

const MIN_HEIGHT = "260px";

/** Markdown source with GitHub-style Write / Preview tabs, or (Block mode) Notion-style blocks. */
export function MarkdownEditor({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [tab, setTab] = useState<"write" | "preview">("write");
  const editorRef = useRef<ReactCodeMirrorRef>(null);
  const [mode, setMode] = useMarkdownMode();
  const tabs = [
    { id: "write", label: "Write" },
    { id: "preview", label: "Preview" },
  ] as const;

  return (
    <div className="md-editor">
      <div className="md-editor-tabs">
        {mode === "normal" && (
        <div className="md-editor-tablist" role="tablist" aria-label="Markdown editor">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`md-editor-tab${tab === t.id ? " active" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
        </div>
        )}
        <span style={{ flex: 1 }} />
        <MarkdownModeToggle mode={mode} onChange={setMode} />
      </div>
      {mode === "block" ? (
        <BlockEditor value={value} onChange={onChange} />
      ) : tab === "write" ? (
        <>
        <MarkdownToolbar editor={editorRef} />
        <CodeEditor
          editorRef={editorRef}
          extraExtensions={markdownExtensions}
          value={value}
          onChange={onChange}
          language="markdown"
          placeholder="# Write Markdown here…"
          minHeight={MIN_HEIGHT}
        />
        </>
      ) : value.trim() ? (
        <MarkdownView content={value} embeds readOnly style={{ minHeight: MIN_HEIGHT, borderRadius: 10 }} />
      ) : (
        <div className="md-editor-empty" style={{ minHeight: MIN_HEIGHT }}>Nothing to preview</div>
      )}
    </div>
  );
}
