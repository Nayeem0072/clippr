# Clippr for Android

A [Capacitor](https://capacitorjs.com) app that opens the deployed Clippr site
(`https://clippr-paste.vercel.app` by default) in a native Android shell. It runs
whatever frontend is live, so web deploys reach the app without a new APK.

## Getting the APK

GitHub Actions builds it (`.github/workflows/android.yml`) on every push that
touches `mobile/`, or on demand from **Actions → Android app → Run workflow**.
Open the run and download the `clippr-android-1.0.<run>` artifact (a zip with the APK).
Install it on a phone with "Install unknown apps" allowed for your browser or file manager.

- `clippr-<version>-debug.apk` is always built. CI signs it with a throwaway debug key, so
  an APK from a different run may refuse to install over it: uninstall first.
- `clippr-<version>.apk` (release) is built only when signing secrets are set (below), and
  installs as an update over earlier release builds.

### Pointing at another deployment

Set the repository variable `CLIPPR_APP_URL` (Settings → Secrets and variables → Actions →
Variables), or fill in "app_url" when running the workflow by hand.

### Release signing (optional)

```bash
keytool -genkeypair -v -keystore clippr.keystore -alias clippr \
  -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 clippr.keystore   # macOS: base64 -i clippr.keystore
```

Add these repository secrets: `ANDROID_KEYSTORE_BASE64` (the base64 output),
`ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`clippr`) and `ANDROID_KEY_PASSWORD`.
Keep the keystore safe: updates must be signed with the same key.

## Local development

Needs Node 22, JDK 21 and the Android SDK (Android Studio).

```bash
cd mobile
npm install
npx cap sync android        # CLIPPR_URL=http://10.0.2.2:5173 npx cap sync android for a local dev server
npx cap open android        # or: cd android && ./gradlew assembleDebug
```

`npm run icons` regenerates the launcher icons and splash screen images from
`frontend/public/favicon.svg`.

## Notes

- `android/app/src/main/assets/clippr-shell.js` runs in every page of the site and makes it
  behave like an app, whatever frontend version is deployed: native downloads and clipboard,
  no tap flash or text selection on buttons, and status/navigation bars that take the colour
  of the page in every theme. Pinch zoom and overscroll stretch are off.
- It also hides the splash screen once the page has rendered, sends logged-out users to the
  login screen instead of the marketing page, and adds pull-to-refresh.

- `www/offline.html` is shown when the site can't be reached.
- The back button goes back through pages and leaves the app when there's no history.
- Downloads: the WebView ignores `<a download>` links, so the web app saves files through
  `frontend/src/lib/saveFile.ts`, which hands them to the native `ClipprFiles` plugin
  (`FileSaverPlugin.java`) when it runs in the app. Android 10+ saves to Downloads/Clippr;
  older versions open the share sheet. Use `saveBlob` for any new download in the web app.
- Copying: `navigator.clipboard` isn't reliable in a WebView, so `copyText`
  (`frontend/src/lib/clipboard.ts`) uses the native `ClipprClipboard` plugin in the app.
- Links to other sites open in the phone's browser, including `target="_blank"` links and
  `window.open` (diagram element links); Clippr links stay in the app.
