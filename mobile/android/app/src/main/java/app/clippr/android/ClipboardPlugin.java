package app.clippr.android;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Copies text to the system clipboard. The WebView's navigator.clipboard isn't reliable
 * (it can reject with "Write permission denied"), so the web app calls
 * {@code Capacitor.nativePromise("ClipprClipboard", "write", { text })} when it runs in
 * the app; see frontend/src/lib/clipboard.ts.
 */
@CapacitorPlugin(name = "ClipprClipboard")
public class ClipboardPlugin extends Plugin {

    @PluginMethod
    public void write(PluginCall call) {
        String text = call.getString("text");
        if (text == null) {
            call.reject("No text to copy");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                ClipboardManager clipboard = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
                clipboard.setPrimaryClip(ClipData.newPlainText("Clippr", text));
                call.resolve();
            } catch (Exception e) {
                call.reject("Couldn't copy to the clipboard", e);
            }
        });
    }
}
