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
 *
 * The window background is set ONCE (install) and afterwards only its colours change.
 * Replacing the window background makes the DecorView reset its padding, which is what keeps
 * the page clear of the system bars, so the whole page jumped by a bar's height for a frame
 * every time the colour changed.
 */
@CapacitorPlugin(name = "ClipprShell")
public class ShellPlugin extends Plugin {

    private static GradientDrawable background;
    private static int lastTop, lastBottom;
    private static Boolean lightTop, lightBottom;

    /** Call once from MainActivity.onCreate. */
    static void install(Window window, int color) {
        lastTop = lastBottom = color;
        // Top third one colour, bottom third the other; the middle is hidden by the WebView.
        background = new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, new int[] { color, color, color, color });
        window.setBackgroundDrawable(background);
        window.getDecorView().requestApplyInsets(); // restore the bar padding the new background reset
        setIconContrast(window, color, color);
    }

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
            if (background != null && (top != lastTop || bottom != lastBottom)) {
                lastTop = top;
                lastBottom = bottom;
                background.setColors(new int[] { top, top, bottom, bottom }); // redraw only, no layout
            }
            setIconContrast(getActivity().getWindow(), top, bottom);
            call.resolve();
        });
    }

    /** Dark icons on light bars and vice versa; only touches the window when it changes. */
    private static void setIconContrast(Window window, int top, int bottom) {
        boolean lt = ColorUtils.calculateLuminance(top) > 0.5;
        boolean lb = ColorUtils.calculateLuminance(bottom) > 0.5;
        if (Boolean.valueOf(lt).equals(lightTop) && Boolean.valueOf(lb).equals(lightBottom)) return;
        lightTop = lt;
        lightBottom = lb;
        WindowInsetsControllerCompat bars = new WindowInsetsControllerCompat(window, window.getDecorView());
        bars.setAppearanceLightStatusBars(lt);
        bars.setAppearanceLightNavigationBars(lb);
    }
}
