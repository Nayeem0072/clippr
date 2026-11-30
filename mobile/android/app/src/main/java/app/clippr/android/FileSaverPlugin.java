package app.clippr.android;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * Saves a file the web app hands over (the WebView can't follow
 * {@code <a download>} links). The page calls it as
 * {@code Capacitor.nativePromise("ClipprFiles", "save", { data, filename, mimeType })}
 * with {@code data} as base64; see frontend/src/lib/saveFile.ts.
 *
 * Android 10+: written to Downloads/Clippr (no permission needed).
 * Older versions: opens the share sheet so the user picks where it goes.
 */
@CapacitorPlugin(name = "ClipprFiles")
public class FileSaverPlugin extends Plugin {

    private static final String FOLDER = "Clippr";

    @PluginMethod
    public void save(PluginCall call) {
        String data = call.getString("data");
        String filename = safeName(call.getString("filename", "download"));
        String mimeType = call.getString("mimeType", "application/octet-stream");
        if (data == null) {
            call.reject("No file data");
            return;
        }

        byte[] bytes;
        try {
            bytes = Base64.decode(data, Base64.DEFAULT);
        } catch (IllegalArgumentException e) {
            call.reject("File data isn't valid base64", e);
            return;
        }

        try {
            JSObject result = new JSObject();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                saveToDownloads(bytes, filename, mimeType);
                toast("Saved to Downloads/" + FOLDER + "/" + filename);
                result.put("location", "downloads");
            } else {
                share(bytes, filename, mimeType);
                result.put("location", "share");
            }
            call.resolve(result);
        } catch (Exception e) {
            toast("Couldn't save " + filename);
            call.reject("Couldn't save the file", e);
        }
    }

    private void saveToDownloads(byte[] bytes, String filename, String mimeType) throws Exception {
        ContentResolver resolver = getContext().getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
        values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER);
        values.put(MediaStore.Downloads.IS_PENDING, 1);

        Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IllegalStateException("MediaStore insert failed");
        try (OutputStream out = resolver.openOutputStream(uri)) {
            if (out == null) throw new IllegalStateException("Couldn't open output stream");
            out.write(bytes);
        } catch (Exception e) {
            resolver.delete(uri, null, null);
            throw e;
        }
        values.clear();
        values.put(MediaStore.Downloads.IS_PENDING, 0);
        resolver.update(uri, values, null, null);
    }

    private void share(byte[] bytes, String filename, String mimeType) throws Exception {
        File dir = new File(getContext().getCacheDir(), "exports");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IllegalStateException("Couldn't create cache dir");
        File file = new File(dir, filename);
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(bytes);
        }
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
        Intent send = new Intent(Intent.ACTION_SEND)
            .setType(mimeType)
            .putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent chooser = Intent.createChooser(send, filename);
        getActivity().runOnUiThread(() -> getActivity().startActivity(chooser));
    }

    private void toast(String message) {
        getActivity().runOnUiThread(() -> Toast.makeText(getContext(), message, Toast.LENGTH_LONG).show());
    }

    /** Keeps the name a plain file name: no folders, no odd characters. */
    static String safeName(String name) {
        String cleaned = name == null ? "" : name.replaceAll("[^\\w.\\- ]+", "-").trim();
        if (cleaned.isEmpty() || cleaned.startsWith(".")) cleaned = "download" + cleaned;
        return cleaned.length() > 120 ? cleaned.substring(0, 120) : cleaned;
    }
}
