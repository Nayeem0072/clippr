// Access to the Android app's native plugins (mobile/). The app loads this site in a WebView
// and Capacitor injects `window.Capacitor` (with the plugin list in `PluginHeaders`), so no
// Capacitor package is needed here. In a normal browser everything returns null.

export type NativeBridge = {
  PluginHeaders?: { name: string }[];
  nativePromise?: (plugin: string, method: string, options: unknown) => Promise<unknown>;
};

/** The bridge, if this page runs inside the app and the app has the named plugin. */
export function nativePlugin(name: string, win: unknown = globalThis): NativeBridge | null {
  const cap = (win as { Capacitor?: NativeBridge }).Capacitor;
  if (!cap?.nativePromise || !cap.PluginHeaders?.some((h) => h.name === name)) return null;
  return cap;
}
