package ua.soda.go.stable;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONObject;
import org.json.JSONArray;
import java.io.*;
import java.net.*;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "SodaUpdate")
public class SodaUpdatePlugin extends Plugin {
    private static final String BASE = "https://raw.githubusercontent.com/YuriyStepanishin/soda-frontend/refs/heads/mobile/go-releases/";
    private static final long MAX_BYTES = 100L * 1024 * 1024;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();

    private HttpURLConnection connect(String path) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(BASE + path).openConnection();
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(15000);
        conn.setReadTimeout(30000);
        conn.setRequestProperty("Cache-Control", "no-cache");
        if (conn.getResponseCode() != 200) {
            int code = conn.getResponseCode(); conn.disconnect();
            throw new IOException("Сервер оновлень: HTTP " + code);
        }
        return conn;
    }

    private JSONObject manifest() throws Exception {
        HttpURLConnection c = connect("manifest.json?t=" + System.currentTimeMillis());
        try (InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096]; int n;
            while ((n = in.read(buf)) != -1) {
                if (out.size() + n > 65536) throw new IOException("Некоректний опис оновлення.");
                out.write(buf, 0, n);
            }
            JSONObject m = new JSONObject(out.toString("UTF-8"));
            String version = m.getString("version");
            if (!version.matches("[0-9]+\\.[0-9]+\\.[0-9]+") ||
                !m.getString("sha256").matches("[a-f0-9]{64}") ||
                !getContext().getPackageName().equals(m.getString("packageName")) ||
                m.getLong("size") <= 0 || m.getLong("size") > MAX_BYTES ||
                m.getLong("versionCode") <= 0)
                throw new IOException("Некоректний опис оновлення.");
            JSONArray parts = m.getJSONArray("parts");
            if (parts.length() < 1 || parts.length() > 128) throw new IOException("Некоректний пакет.");
            for (int i = 0; i < parts.length(); i++) {
                String expected = String.format(java.util.Locale.ROOT, "SODA-GO-%s.apk.part%03d", version, i);
                if (!expected.equals(parts.getString(i))) throw new IOException("Некоректна адреса пакета.");
            }
            return m;
        } finally { c.disconnect(); }
    }

    @SuppressWarnings("deprecation")
    private PackageInfo installed() throws PackageManager.NameNotFoundException {
        return getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), PackageManager.GET_SIGNATURES);
    }
    @SuppressWarnings("deprecation")
    private long code(PackageInfo p) {
        return Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode;
    }

    @PluginMethod
    public void check(PluginCall call) {
        worker.execute(() -> {
            try {
                JSONObject m = manifest();
                JSObject result = new JSObject();
                result.put("version", m.getString("version"));
                result.put("available", m.getLong("versionCode") > code(installed()));
                call.resolve(result);
            } catch (Exception e) { call.reject(e.getMessage(), e); }
        });
    }

    @PluginMethod
    public void install(PluginCall call) {
        worker.execute(() -> {
            File partial = null;
            try {
                JSONObject m = manifest();
                PackageInfo current = installed();
                if (m.getLong("versionCode") <= code(current)) {
                    JSObject result = new JSObject(); result.put("state", "current"); call.resolve(result); return;
                }
                if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
                    getActivity().runOnUiThread(() -> {
                        try {
                            Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + getContext().getPackageName()));
                            getActivity().startActivity(intent);
                            JSObject result = new JSObject(); result.put("state", "permission"); call.resolve(result);
                        } catch (Exception e) { call.reject(e.getMessage(), e); }
                    });
                    return;
                }
                File dir = new File(getContext().getCacheDir(), "soda-updates");
                if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Не вдалося створити папку оновлень.");
                File apk = new File(dir, "update.apk");
                partial = new File(dir, "update-download.apk");
                MessageDigest hash = MessageDigest.getInstance("SHA-256");
                long total = 0, size = m.getLong("size");
                JSONArray parts = m.getJSONArray("parts");
                int lastPercent = -1;
                try (FileOutputStream out = new FileOutputStream(partial)) {
                    for (int i = 0; i < parts.length(); i++) {
                        HttpURLConnection conn = connect(parts.getString(i));
                        try (InputStream in = conn.getInputStream()) {
                            byte[] buf = new byte[65536]; int n;
                            while ((n = in.read(buf)) != -1) {
                                total += n;
                                if (total > size || total > MAX_BYTES) throw new IOException("Некоректний розмір пакета.");
                                out.write(buf, 0, n); hash.update(buf, 0, n);
                                int percent = (int)(100 * total / size);
                                if (percent != lastPercent) {
                                    lastPercent = percent;
                                    JSObject progress = new JSObject(); progress.put("percent", percent);
                                    notifyListeners("progress", progress);
                                }
                            }
                        } finally { conn.disconnect(); }
                    }
                }
                StringBuilder digest = new StringBuilder();
                for (byte b : hash.digest()) digest.append(String.format(java.util.Locale.ROOT, "%02x", b & 0xff));
                if (total != size || !m.getString("sha256").equals(digest.toString()))
                    throw new IOException("Пакет неповний або пошкоджений.");
                @SuppressWarnings("deprecation")
                PackageInfo incoming = getContext().getPackageManager().getPackageArchiveInfo(partial.getAbsolutePath(), PackageManager.GET_SIGNATURES);
                if (incoming == null || !current.packageName.equals(incoming.packageName) ||
                    code(incoming) != m.getLong("versionCode") || !m.getString("version").equals(incoming.versionName) ||
                    incoming.signatures == null || current.signatures == null ||
                    !Arrays.equals(incoming.signatures, current.signatures))
                    throw new IOException("Підпис або версія APK не відповідають встановленому SODA GO.");
                if (apk.exists() && !apk.delete()) throw new IOException("Не вдалося підготувати пакет.");
                if (!partial.renameTo(apk)) throw new IOException("Не вдалося підготувати пакет.");
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".updates", apk);
                getActivity().runOnUiThread(() -> {
                    try {
                        Intent intent = new Intent(Intent.ACTION_VIEW);
                        intent.setDataAndType(uri, "application/vnd.android.package-archive");
                        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        getActivity().startActivity(intent);
                        JSObject result = new JSObject(); result.put("state", "installer"); call.resolve(result);
                    } catch (Exception e) { call.reject(e.getMessage(), e); }
                });
            } catch (Exception e) { call.reject(e.getMessage(), e); }
            finally { if (partial != null && partial.exists()) partial.delete(); }
        });
    }
}
