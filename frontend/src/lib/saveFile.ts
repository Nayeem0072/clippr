// Saves a Blob as a file. In a browser that's an <a download> click; inside the Android app
// (mobile/) the WebView ignores download links, so the file goes to the app's native
// "ClipprFiles" plugin instead, which writes it to Downloads/Clippr.

type NativeBridge = {
  PluginHeaders?: { name: string }[];
  nativePromise?: (plugin: string, method: string, options: unknown) => Promise<unknown>;
};

const PLUGIN = "ClipprFiles";

/** The Capacitor bridge, if this page runs inside the Android app and it has the plugin. */
export function nativeFileBridge(win: unknown = globalThis): NativeBridge | null {
  const cap = (win as { Capacitor?: NativeBridge }).Capacitor;
  if (!cap?.nativePromise || !cap.PluginHeaders?.some((h) => h.name === PLUGIN)) return null;
  return cap;
}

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
