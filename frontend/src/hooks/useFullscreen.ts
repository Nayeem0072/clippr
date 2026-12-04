import { useCallback, useEffect, useState } from "react";

/** Where Escape belongs to the editor (Excalidraw deselects, CodeMirror/Vim leaves insert mode), not to us. */
const ESC_OWNERS = ".excalidraw, .cm-editor, input, textarea, select, [role='dialog']";

/**
 * In-page full screen for the paste editors and viewer: the page's `.is-full` element covers the
 * window (see index.css). Escape leaves it, unless an editor inside wants the key.
 */
export function useFullscreen() {
  const [full, setFull] = useState(false);
  const toggle = useCallback(() => setFull((f) => !f), []);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if ((e.target as Element | null)?.closest?.(ESC_OWNERS)) return;
      setFull(false);
    };
    document.addEventListener("keydown", onKey);
    document.documentElement.classList.add("has-fullscreen");
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("has-fullscreen");
    };
  }, [full]);

  return { full, toggle, setFull };
}
