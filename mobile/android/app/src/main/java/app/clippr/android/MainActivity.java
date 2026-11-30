package app.clippr.android;

import android.annotation.SuppressLint;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.os.Message;
import android.view.View;
import android.webkit.WebSettings;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.Logger;
import com.getcapacitor.WebViewListener;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Collections;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {

    private static final int APP_BG = 0xFF1C1C22; // --color-bg of the default Dark theme

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugins must be registered before the bridge starts.
        registerPlugin(FileSaverPlugin.class);
        registerPlugin(ClipboardPlugin.class);
        registerPlugin(ShellPlugin.class);
        super.onCreate(savedInstanceState);

        // Start with the dark theme's colours until the page reports its own.
        ShellPlugin.apply(getWindow(), APP_BG, APP_BG);
        WebSettings settings = getBridge().getWebView().getSettings();
        settings.setSupportZoom(false); // no pinch/double-tap zoom: it's an app, not a web page
        settings.setBuiltInZoomControls(false);
        // No stretch/glow at the ends of a scroll: it stretched the whole page, fixed nav included.
        getBridge().getWebView().setOverScrollMode(View.OVER_SCROLL_NEVER);

        injectShellScript();
        handleNewWindows();

        // Android's back button/gesture walks back through the app's pages
        // and only leaves the app when there's no history left.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                }
            }
        });
    }

    /**
     * Runs assets/clippr-shell.js at the start of every Clippr page: native downloads and
     * clipboard, app-like touch styles, and bar colours that follow the page.
     */
    private void injectShellScript() {
        String script;
        try (InputStream in = getAssets().open("clippr-shell.js")) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            script = out.toString("UTF-8");
        } catch (IOException e) {
            Logger.error("Couldn't read clippr-shell.js", e);
            return;
        }

        WebView webView = getBridge().getWebView();
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            String origin = Uri.parse(getBridge().getAppUrl()).buildUpon().path(null).fragment(null).clearQuery().build().toString();
            try {
                WebViewCompat.addDocumentStartJavaScript(webView, script, Collections.singleton(origin));
            } catch (IllegalArgumentException e) {
                Logger.warn("Document-start script rejected; injecting after load instead");
            }
        }
        // Also run it when each page finishes loading: the first page is already loading by now,
        // so it may have missed the document-start script, and old WebViews don't support one.
        // The script guards against running twice.
        final String fallback = script;
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public void onPageLoaded(WebView view) {
                view.evaluateJavascript(fallback, null);
            }
        });
    }

    /**
     * Links with target="_blank" and window.open() (diagram element links, for example)
     * would otherwise do nothing or replace the app with a blank page. Catch the new
     * window's first URL instead: other sites open in the browser, Clippr pages open here.
     */
    @SuppressLint("SetJavaScriptEnabled")
    private void handleNewWindows() {
        Bridge bridge = getBridge();
        WebView webView = bridge.getWebView();
        webView.getSettings().setSupportMultipleWindows(true);
        webView.getSettings().setJavaScriptCanOpenWindowsAutomatically(true);
        webView.setWebChromeClient(new BridgeWebChromeClient(bridge) {
            @Override
            public boolean onCreateWindow(WebView view, boolean isDialog, boolean isUserGesture, Message resultMsg) {
                WebView popup = new WebView(MainActivity.this);
                popup.getSettings().setJavaScriptEnabled(true);
                popup.setWebViewClient(new WebViewClient() {
                    private boolean handled = false;

                    private void open(WebView v, Uri url) {
                        if (handled) return;
                        handled = true;
                        // launchIntent opens other hosts externally and returns false for the app's own.
                        if (!bridge.launchIntent(url)) {
                            webView.loadUrl(url.toString());
                        }
                        v.post(v::destroy);
                    }

                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                        open(v, request.getUrl());
                        return true;
                    }

                    // Some WebView versions load a popup's first URL without asking above.
                    @Override
                    public void onPageStarted(WebView v, String url, Bitmap favicon) {
                        if (!handled && url != null && !url.startsWith("about:")) {
                            v.stopLoading();
                            open(v, Uri.parse(url));
                        }
                    }
                });
                WebView.WebViewTransport transport = (WebView.WebViewTransport) resultMsg.obj;
                transport.setWebView(popup);
                resultMsg.sendToTarget();
                return true;
            }
        });
    }
}
