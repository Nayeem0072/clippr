package app.clippr.android;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.view.View;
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
 * The page is kept clear of the system bars by padding on the DecorView, so the bars sit over
 * that padding. We paint it with our own drawables in the DecorView's overlay:
 * - not the window background: the splash screen replaces that when it hides, and replacing
 *   it ourselves resets the DecorView padding, which made the page jump by a bar's height;
 * - changing a colour only redraws, it never relayouts.
 */
@CapacitorPlugin(name = "ClipprShell")
public class ShellPlugin extends Plugin {

    private static ColorDrawable top, bottom, left, right;

    /** Call once from MainActivity.onCreate, after super.onCreate. */
    static void install(Activity activity, int color) {
        View decor = activity.getWindow().getDecorView();
        top = new ColorDrawable(color);
        bottom = new ColorDrawable(color);
        left = new ColorDrawable(color); // side bars in landscape take the bottom colour
        right = new ColorDrawable(color);
        decor.getOverlay().add(top);
        decor.getOverlay().add(bottom);
        decor.getOverlay().add(left);
        decor.getOverlay().add(right);
        // Padding changes (bars, keyboard, rotation) cause a layout pass; follow them.
        decor.getViewTreeObserver().addOnGlobalLayoutListener(() -> fitToPadding(decor));
        fitToPadding(decor);
        setIconContrast(activity.getWindow(), color, color);
    }

    private static void fitToPadding(View decor) {
        int w = decor.getWidth(), h = decor.getHeight();
        top.setBounds(0, 0, w, decor.getPaddingTop());
        bottom.setBounds(0, h - decor.getPaddingBottom(), w, h);
        left.setBounds(0, 0, decor.getPaddingLeft(), h);
        right.setBounds(w - decor.getPaddingRight(), 0, w, h);
    }

    @PluginMethod
    public void setBarColors(PluginCall call) {
        int t, b;
        try {
            t = Color.parseColor(call.getString("top", "#1C1C22"));
            b = Color.parseColor(call.getString("bottom", "#1C1C22"));
        } catch (IllegalArgumentException e) {
            call.reject("Bad colour", e);
            return;
        }
        getActivity().runOnUiThread(() -> {
            if (top != null) {
                if (top.getColor() != t) top.setColor(t);
                if (bottom.getColor() != b) {
                    bottom.setColor(b);
                    left.setColor(b);
                    right.setColor(b);
                }
            }
            setIconContrast(getActivity().getWindow(), t, b);
            call.resolve();
        });
    }

    /**
     * Dark icons on light bars and vice versa. Re-applied on every report (cheap, no layout)
     * because the splash screen and the SystemBars plugin can reset it.
     */
    private static void setIconContrast(Window window, int t, int b) {
        boolean lt = ColorUtils.calculateLuminance(t) > 0.5;
        boolean lb = ColorUtils.calculateLuminance(b) > 0.5;
        WindowInsetsControllerCompat bars = new WindowInsetsControllerCompat(window, window.getDecorView());
        bars.setAppearanceLightStatusBars(lt);
        bars.setAppearanceLightNavigationBars(lb);
    }
}
