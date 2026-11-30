package app.clippr.android;

import android.annotation.SuppressLint;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.os.Message;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Plugins must be registered before the bridge starts.
        registerPlugin(FileSaverPlugin.class);
        registerPlugin(ClipboardPlugin.class);
        super.onCreate(savedInstanceState);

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
