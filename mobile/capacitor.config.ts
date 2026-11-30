import type { CapacitorConfig } from "@capacitor/cli";

// The app is a native shell around the deployed web app, so it always runs the
// current frontend and talks to the same-origin /api (no CORS or build-time
// API URL needed). Override with CLIPPR_URL when syncing, e.g. for a preview.
const appUrl = process.env.CLIPPR_URL || "https://clippr-paste.vercel.app";

const config: CapacitorConfig = {
  appId: "app.clippr.android",
  appName: "Clippr",
  // Only shown if the remote URL can't be loaded at all.
  webDir: "www",
  server: {
    url: appUrl,
    cleartext: appUrl.startsWith("http://"),
    errorPath: "offline.html",
  },
  plugins: {
    // Keep the page clear of the status and navigation bars.
    SystemBars: { insetsHandling: "native" },
  },
  android: {
    backgroundColor: "#1C1C22",
  },
};

export default config;
