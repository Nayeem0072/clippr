// Copies text to the clipboard. Inside the Android app (mobile/) the WebView's
// navigator.clipboard can reject, so the text goes to the native "ClipprClipboard" plugin.
// Rejects if nothing worked, so callers can show an error instead of "Copied".

import { nativePlugin } from "./nativeBridge";

const PLUGIN = "ClipprClipboard";

export const nativeClipboard = (win: unknown = globalThis) => nativePlugin(PLUGIN, win);

/** Old-style copy through a hidden textarea, for when the Clipboard API is missing or refuses. */
function execCommandCopy(text: string): boolean {
  if (typeof document === "undefined") return false;
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    ta.remove();
  }
}

export async function copyText(
  text: string,
  { bridge = nativeClipboard(), clipboard = globalThis.navigator?.clipboard as Pick<Clipboard, "writeText"> | undefined, fallback = execCommandCopy } = {},
): Promise<void> {
  if (bridge?.nativePromise) {
    await bridge.nativePromise(PLUGIN, "write", { text });
    return;
  }
  if (clipboard?.writeText) {
    try {
      await clipboard.writeText(text);
      return;
    } catch {
      // fall through
    }
  }
  if (!fallback(text)) throw new Error("Couldn't copy to the clipboard");
}
