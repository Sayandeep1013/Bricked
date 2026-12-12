package com.sayandeep.bricked;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import com.getcapacitor.Bridge;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.plugin.WebView;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.cert.CertificateFactory;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * In-app updates (GAME_PLAN §30). The game is web files inside a small Android shell, so an update is
 * just newer web files: no APK, no installer, no permissions. JavaScript decides when
 * (src/app/updates.ts); this class trusts nothing it is given: a bundle must come from this repo's
 * releases, be newer, match its SHA-256, and be signed with the key that signed this app.
 *
 * A new bundle is on trial until it calls ready(). If it doesn't, the one before it comes back.
 */
@CapacitorPlugin(name = "Updater")
public class UpdaterPlugin extends Plugin {
    /** Raise this together with NATIVE_LEVEL in src/core/release.ts when the game needs new Android code. */
    static final int NATIVE_LEVEL = 1;

    private static final String RELEASES = "https://github.com/Sayandeep1013/Bricked/releases/download/";
    private static final long MAX_BYTES = 100L * 1024 * 1024;
    private static final long TRIAL_MS = 20_000;

    private static final String PREFS = "updater", BINARY = "binary", VERSION = "version", TRIAL = "trial",
        OLD_VERSION = "oldVersion", OLD_PATH = "oldPath", UNDONE = "undone";

    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private volatile boolean cancelled = false;

    /** A problem with words fit for the code in updates.ts, which turns them into a message. */
    private static class UpdateError extends Exception {
        final String code;
        UpdateError(String code, String detail) { super(detail); this.code = code; }
    }

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }
    /** Where Capacitor remembers the folder it serves. It forgets it by itself when a new APK is installed. */
    private static SharedPreferences served(Context c) { return c.getSharedPreferences(WebView.WEBVIEW_PREFS_NAME, Context.MODE_PRIVATE); }
    private static File folder(Context c) { return new File(c.getFilesDir(), "web"); }

    /** Before the game loads: start clean after a new APK, and undo a bundle that never got going. */
    @SuppressLint("ApplySharedPref")
    static void beforeStart(Context c) {
        SharedPreferences p = prefs(c);
        String binary = String.valueOf(versionCode(c));
        if (!binary.equals(p.getString(BINARY, null))) {
            WebBundle.remove(folder(c));
            WebBundle.remove(new File(c.getCacheDir(), "updates"));
            served(c).edit().remove(WebView.CAP_SERVER_PATH).commit();
            p.edit().clear().putString(BINARY, binary).commit();
        } else if (p.contains(TRIAL)) undo(c);
    }

    /** Back to what ran before. Returns its folder, or "" for the files inside the APK. */
    @SuppressLint("ApplySharedPref")
    private static String undo(Context c) {
        SharedPreferences p = prefs(c);
        String path = p.getString(OLD_PATH, "");
        served(c).edit().putString(WebView.CAP_SERVER_PATH, path).commit();
        p.edit().putString(UNDONE, p.getString(TRIAL, "")).putString(VERSION, p.getString(OLD_VERSION, ""))
            .remove(TRIAL).remove(OLD_PATH).remove(OLD_VERSION).commit();
        return path;
    }

    @Override
    protected void handleOnDestroy() { cancelled = true; worker.shutdown(); main.removeCallbacksAndMessages(null); }

    // ------------------------------------------------------------------------------------------ calls

    /** Downloads, checks and unpacks { url, sha256, version }. Sends "progress" { done, total }. */
    @PluginMethod
    public void download(PluginCall call) {
        final String url = call.getString("url", ""), sha = call.getString("sha256", "").toLowerCase(Locale.ROOT);
        final String version = call.getString("version", "");
        if (!url.startsWith(RELEASES) || url.contains("..") || !url.endsWith(".zip") || !sha.matches("[0-9a-f]{64}")
            || !WebBundle.newer(version, current())) {
            call.reject("Not a newer Bricked release", "invalid");
            return;
        }
        cancelled = false;
        worker.execute(() -> {
            File zip = new File(getContext().getCacheDir(), "update.zip");
            try {
                // The signature first: it is tiny, and without it there is nothing to download.
                ByteArrayOutputStream sig = new ByteArrayOutputStream();
                fetch(url + ".sig", sig, 8 * 1024, false);
                if (!WebBundle.signedBy(appKey(), NATIVE_LEVEL, version, sha, sig.toByteArray())) throw new UpdateError("invalid", "Not signed with this app's key");
                String got;
                try (OutputStream out = new FileOutputStream(zip)) { got = fetch(url, out, MAX_BYTES, true); }
                if (!sha.equals(got)) throw new UpdateError("damaged", "The download doesn't match its checksum");
                WebBundle.unpack(zip, new File(folder(getContext()), version));
                call.resolve();
            } catch (UpdateError e) {
                call.reject(e.getMessage(), e.code);
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()), cancelled ? "cancelled" : "network");
            } finally {
                zip.delete();
            }
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) { cancelled = true; call.resolve(); }

    /** Switches to a downloaded { version } and loads it. */
    @PluginMethod
    @SuppressLint("ApplySharedPref")
    public void apply(PluginCall call) {
        String version = call.getString("version", "");
        File dir = new File(folder(getContext()), version);
        if (!WebBundle.newer(version, current()) || !new File(dir, "index.html").isFile()) { call.reject("Nothing to switch to", "invalid"); return; }
        Context c = getContext();
        prefs(c).edit().putString(OLD_PATH, served(c).getString(WebView.CAP_SERVER_PATH, "")).putString(OLD_VERSION, prefs(c).getString(VERSION, ""))
            .putString(TRIAL, version).putString(VERSION, version).remove(UNDONE).commit();
        served(c).edit().putString(WebView.CAP_SERVER_PATH, dir.getPath()).commit();
        call.resolve();
        main.postDelayed(() -> { if (prefs(c).contains(TRIAL)) serve(undo(c)); }, TRIAL_MS);
        serve(dir.getPath());
    }

    /** The game is up and running. Tells { updated } right after an update, { undone } if one had to be taken back. */
    @PluginMethod
    public void ready(PluginCall call) {
        main.removeCallbacksAndMessages(null);
        Context c = getContext();
        SharedPreferences p = prefs(c);
        JSObject out = new JSObject();
        if (p.contains(TRIAL)) out.put("updated", p.getString(TRIAL, ""));
        if (p.contains(UNDONE)) out.put("undone", p.getString(UNDONE, ""));
        p.edit().remove(TRIAL).remove(OLD_PATH).remove(OLD_VERSION).remove(UNDONE).apply();
        call.resolve(out);
        // Only the bundle in use is worth keeping.
        String keep = p.getString(VERSION, "");
        worker.execute(() -> {
            File[] all = folder(c).listFiles();
            if (all != null) for (File f : all) if (!f.getName().equals(keep)) WebBundle.remove(f);
        });
    }

    // ------------------------------------------------------------------------------------------ work

    private void serve(String path) {
        main.post(() -> {
            bridge.getWebView().clearCache(true); // files only: the game's saved progress is not in there
            if (path.isEmpty()) bridge.setServerAssetPath(Bridge.DEFAULT_WEB_ASSET_DIR);
            else bridge.setServerBasePath(path);
        });
    }

    /** The version of the web files in use. */
    private String current() {
        String v = prefs(getContext()).getString(VERSION, "");
        if (!v.isEmpty()) return v;
        try { return getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0).versionName; }
        catch (PackageManager.NameNotFoundException e) { return ""; }
    }

    @SuppressWarnings("deprecation")
    private static long versionCode(Context c) {
        try {
            PackageInfo p = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode;
        } catch (PackageManager.NameNotFoundException e) { return 0; }
    }

    /** The public half of the key this app is signed with. */
    @SuppressWarnings("deprecation")
    @SuppressLint("PackageManagerGetSignatures")
    private PublicKey appKey() throws Exception {
        PackageManager pm = getContext().getPackageManager();
        String me = getContext().getPackageName();
        Signature[] s = Build.VERSION.SDK_INT >= 28
            ? pm.getPackageInfo(me, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo.getApkContentsSigners()
            : pm.getPackageInfo(me, PackageManager.GET_SIGNATURES).signatures;
        return CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(s[0].toByteArray())).getPublicKey();
    }

    /** Copies a URL into `out` and returns its SHA-256. */
    private String fetch(String url, OutputStream out, long max, boolean tell) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(20000);
        c.setRequestProperty("Accept-Encoding", "identity"); // so the length is the real one
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            long total = c.getContentLength(), done = 0, told = 0;
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            try (InputStream in = c.getInputStream()) {
                byte[] buf = new byte[32 * 1024];
                for (int n; (n = in.read(buf)) > 0; ) {
                    if (cancelled) throw new UpdateError("cancelled", "Cancelled");
                    if ((done += n) > max) throw new UpdateError("invalid", "Too large");
                    out.write(buf, 0, n);
                    md.update(buf, 0, n);
                    long now = System.nanoTime() / 1_000_000;
                    if (tell && (now - told > 60 || done == total)) {
                        told = now;
                        notifyListeners("progress", new JSObject().put("done", done).put("total", total));
                    }
                }
            }
            return WebBundle.hex(md);
        } finally {
            c.disconnect();
        }
    }
}
