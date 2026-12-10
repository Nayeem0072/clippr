// Saves a Blob as a file. In a browser that's an <a download> click; inside the Android app
// (mobile/) the WebView ignores download links, so the file goes to the app's native
// "ClipprFiles" plugin instead, which writes it to Downloads/Clippr.

import { nativePlugin } from "./nativeBridge";

const PLUGIN = "ClipprFiles";

export const nativeFileBridge = (win: unknown = globalThis) => nativePlugin(PLUGIN, win);

/** Base64 of the blob's bytes, without a data: URL prefix. */
export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const CHUNK = 0x8000; // keep String.fromCharCode's argument list small
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export async function saveBlob(blob: Blob, filename: string, bridge = nativeFileBridge()): Promise<void> {
  if (bridge?.nativePromise) {
    await bridge.nativePromise(PLUGIN, "save", {
      data: await blobToBase64(blob),
      filename,
      mimeType: blob.type || "application/octet-stream",
    });
    return;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A file name made safe for every OS: runs of other characters become "-", at most 80 long. */
export function safeFileName(name: string, fallback: string) {
  return (name.trim() || fallback).replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || fallback;
}
