package com.sayandeep.bricked;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * In-app updates (GAME_PLAN §30): downloads a release of this app, checks it, and installs it over
 * this version. JavaScript decides when (src/app/updates.ts); this class trusts nothing it is given:
 * the file must come from this repo's releases, match its SHA-256, be this app, be newer, and carry
 * the same signature. Android checks the signature again itself.
 */
@CapacitorPlugin(name = "Updater")
public class UpdaterPlugin extends Plugin {
    private static final String RELEASES = "https://github.com/Sayandeep1013/Bricked/releases/download/";
    private static final long MAX_BYTES = 200L * 1024 * 1024;

    private static WeakReference<UpdaterPlugin> live = new WeakReference<>(null);

    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile boolean cancelled = false;

    /** A problem with words fit for the code in updates.ts, which turns them into a message. */
    private static class UpdateError extends Exception {
        final String code;
        UpdateError(String code, String detail) { super(detail); this.code = code; }
    }

    @Override
    public void load() { live = new WeakReference<>(this); }

    @Override
    protected void handleOnDestroy() { cancelled = true; worker.shutdown(); }

    // ------------------------------------------------------------------------------------------ calls

    /** Whether Android already lets this app install updates. */
    @PluginMethod
    public void access(PluginCall call) { call.resolve(new JSObject().put("allowed", allowed())); }

    /** Opens this app's own "Allow from this source" switch; resolves when the player comes back. */
    @PluginMethod
    public void requestAccess(PluginCall call) {
        if (allowed()) { access(call); return; }
        Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
        try { startActivityForResult(call, i, "accessDone"); } catch (RuntimeException e) { call.reject("No settings screen", "access"); }
    }

    @ActivityCallback
    private void accessDone(PluginCall call, ActivityResult result) { if (call != null) access(call); }

    /** Downloads and checks { url, sha256, version }. Sends "progress" { done, total }. */
    @PluginMethod
    public void download(PluginCall call) {
        final String url = call.getString("url", ""), sha = call.getString("sha256", "").toLowerCase(Locale.ROOT);
        final String version = call.getString("version", "");
        if (!url.startsWith(RELEASES) || url.contains("..") || !sha.matches("[0-9a-f]{64}") || !version.matches("[0-9.]{1,20}")) {
            call.reject("Not a Bricked release", "invalid");
            return;
        }
        cancelled = false;
        worker.execute(() -> {
            try {
                File apk = file(version);
                // Already here from an earlier try (the app may have been closed in between).
                if (!apk.exists() || !sha.equals(hash(apk))) fetch(url, sha, apk);
                verify(apk);
                call.resolve();
            } catch (UpdateError e) {
                call.reject(e.getMessage(), e.code);
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()), cancelled ? "cancelled" : "network");
            }
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) { cancelled = true; call.resolve(); }

    /** Installs a checked download. Success ends this process; anything else arrives as "result". */
    @PluginMethod
    public void install(PluginCall call) {
        final String version = call.getString("version", "");
        if (!version.matches("[0-9.]{1,20}")) { call.reject("Bad version", "invalid"); return; }
        worker.execute(() -> {
            try {
                File apk = file(version);
                verify(apk);
                commit(apk);
                call.resolve();
            } catch (UpdateError e) {
                call.reject(e.getMessage(), e.code);
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()), "install");
            }
        });
    }

    // ------------------------------------------------------------------------------------------ work

    private boolean allowed() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getContext().getPackageManager().canRequestPackageInstalls();
    }

    private File file(String version) throws IOException {
        File dir = new File(getContext().getCacheDir(), "updates");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("No room for the update");
        return new File(dir, "bricked-" + version + ".apk");
    }

    private void fetch(String url, String sha, File to) throws Exception {
        // Only ever keep one download.
        File[] old = to.getParentFile().listFiles();
        if (old != null) for (File f : old) f.delete();
        File part = new File(to.getPath() + ".part");
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(20000);
        c.setRequestProperty("Accept-Encoding", "identity"); // so the length is the real one
        try {
            if (c.getResponseCode() != 200) throw new UpdateError("network", "HTTP " + c.getResponseCode());
            long total = c.getContentLength(), done = 0, told = 0;
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(part)) {
                byte[] buf = new byte[32 * 1024];
                for (int n; (n = in.read(buf)) > 0; ) {
                    if (cancelled) throw new UpdateError("cancelled", "Cancelled");
                    out.write(buf, 0, n);
                    md.update(buf, 0, n);
                    done += n;
                    if (done > MAX_BYTES) throw new UpdateError("invalid", "Too large");
                    long now = System.nanoTime() / 1_000_000;
                    if (now - told > 60 || done == total) {
                        told = now;
                        notifyListeners("progress", new JSObject().put("done", done).put("total", total));
                    }
                }
            }
            if (!sha.equals(hex(md.digest()))) throw new UpdateError("damaged", "The download doesn't match its checksum");
            if (!part.renameTo(to)) throw new IOException("Couldn't keep the download");
        } finally {
            c.disconnect();
            part.delete(); // gone already if it was renamed
        }
    }

    /** This app, newer, and signed with the same key. Deletes the file if not. */
    private void verify(File apk) throws UpdateError {
        PackageManager pm = getContext().getPackageManager();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo next = pm.getPackageArchiveInfo(apk.getPath(), flags), mine;
        try { mine = pm.getPackageInfo(getContext().getPackageName(), flags); } catch (PackageManager.NameNotFoundException e) {
            throw new UpdateError("invalid", "Can't read this app");
        }
        String bad = null, code = "invalid";
        if (next == null || !mine.packageName.equals(next.packageName)) { bad = "Not a Bricked app"; code = "damaged"; }
        else if (versionCode(next) <= versionCode(mine)) bad = "Not newer than this version";
        else {
            Set<String> a = signers(mine), b = signers(next);
            // Some Android versions can't read a file's signers; the system's own check still applies.
            if (!b.isEmpty() && !a.equals(b)) bad = "Signed with a different key";
        }
        if (bad != null) { apk.delete(); throw new UpdateError(code, bad); }
    }

    @SuppressWarnings("deprecation")
    private static long versionCode(PackageInfo p) { return Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode; }

    @SuppressWarnings("deprecation")
    private static Set<String> signers(PackageInfo p) {
        Signature[] all = Build.VERSION.SDK_INT >= 28
            ? (p.signingInfo == null ? null : p.signingInfo.getApkContentsSigners())
            : p.signatures;
        Set<String> out = new HashSet<>();
        if (all != null) for (Signature s : all) out.add(s.toCharsString());
        return out;
    }

    private void commit(File apk) throws IOException {
        Context ctx = getContext();
        PackageInstaller pi = ctx.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(ctx.getPackageName());
        p.setSize(apk.length());
        // Android 12+ lets an app update itself without asking again. If it disagrees, it asks.
        if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = pi.createSession(p);
        try (PackageInstaller.Session s = pi.openSession(id)) {
            try (InputStream in = new FileInputStream(apk); OutputStream out = s.openWrite("bricked", 0, apk.length())) {
                byte[] buf = new byte[64 * 1024];
                for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
                s.fsync(out);
            }
            UpdateReceiver.expect(ctx);
            Intent i = new Intent(ctx, UpdateReceiver.class).setAction(UpdateReceiver.STATUS);
            // Mutable: the installer adds the outcome to it. It can only ever reach our own receiver.
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            s.commit(PendingIntent.getBroadcast(ctx, id, i, flags).getIntentSender());
        } catch (IOException | RuntimeException e) {
            try { pi.abandonSession(id); } catch (RuntimeException ignored) { /* already gone */ }
            throw e;
        }
    }

    /** From UpdateReceiver: Android wants the player's OK. Shows its dialog over the game. */
    static boolean confirm(Intent dialog) {
        UpdaterPlugin p = live.get();
        if (p == null || p.getActivity() == null) return false;
        p.getActivity().startActivity(dialog);
        p.notifyListeners("result", new JSObject().put("state", "asking"));
        return true;
    }

    /** From UpdateReceiver: the install didn't happen. */
    static void failed(boolean cancelled, String detail) {
        UpdaterPlugin p = live.get();
        if (p != null) p.notifyListeners("result", new JSObject().put("state", cancelled ? "cancelled" : "failed").put("detail", detail));
    }

    private static String hash(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[64 * 1024];
            for (int n; (n = in.read(buf)) > 0; ) md.update(buf, 0, n);
        }
        return hex(md.digest());
    }

    private static String hex(byte[] b) {
        StringBuilder s = new StringBuilder();
        for (byte x : b) s.append(String.format(Locale.ROOT, "%02x", x));
        return s.toString();
    }
}
