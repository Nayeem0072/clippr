package app.clippr.android;

import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.view.Window;
import androidx.core.graphics.ColorUtils;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Colours the status and navigation bar areas to match the page (clippr-shell.js sends the
 * colours at the top and bottom of the screen), so the app doesn't sit between grey bars.
 */
@CapacitorPlugin(name = "ClipprShell")
public class ShellPlugin extends Plugin {

    @PluginMethod
    public void setBarColors(PluginCall call) {
        int top, bottom;
        try {
            top = Color.parseColor(call.getString("top", "#1C1C22"));
            bottom = Color.parseColor(call.getString("bottom", "#1C1C22"));
        } catch (IllegalArgumentException e) {
            call.reject("Bad colour", e);
            return;
        }
        getActivity().runOnUiThread(() -> {
            apply(getActivity().getWindow(), top, bottom);
            call.resolve();
        });
    }

    static void apply(Window window, int top, int bottom) {
        // The bars sit over the window background (the WebView is padded clear of them).
        // Top third one colour, bottom third the other; the middle is hidden by the WebView.
        window.setBackgroundDrawable(
            new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[] { top, top, bottom, bottom })
        );
        WindowInsetsControllerCompat bars = new WindowInsetsControllerCompat(window, window.getDecorView());
        bars.setAppearanceLightStatusBars(ColorUtils.calculateLuminance(top) > 0.5);
        bars.setAppearanceLightNavigationBars(ColorUtils.calculateLuminance(bottom) > 0.5);
    }
}
