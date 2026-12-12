package com.sayandeep.bricked;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.Signature;
import java.util.Locale;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/** The checks on a downloaded web bundle (GAME_PLAN §30). Plain Java, so CI can test it. */
final class WebBundle {
    private static final long MAX_UNPACKED = 200L * 1024 * 1024;
    private static final int MAX_FILES = 5000;

    private WebBundle() {}

    /** What the release key signs: this exact file, as this version, for this native level. */
    static byte[] statement(int level, String version, String sha256) {
        return ("bricked-web\n" + level + "\n" + version + "\n" + sha256 + "\n").getBytes(StandardCharsets.UTF_8);
    }

    static boolean signedBy(PublicKey key, int level, String version, String sha256, byte[] signature) {
        try {
            Signature s = Signature.getInstance("SHA256withRSA");
            s.initVerify(key);
            s.update(statement(level, version, sha256));
            return s.verify(signature);
        } catch (GeneralSecurityException e) {
            return false;
        }
    }

    /** Is x.y.z version `a` newer than `b`? False if either is anything else. */
    static boolean newer(String a, String b) {
        String shape = "\\d{1,6}\\.\\d{1,6}\\.\\d{1,6}";
        if (a == null || b == null || !a.matches(shape) || !b.matches(shape)) return false;
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < 3; i++) {
            int d = Integer.parseInt(x[i]) - Integer.parseInt(y[i]);
            if (d != 0) return d > 0;
        }
        return false;
    }

    /** Unpacks into `dir`, which appears only when everything went well. */
    static void unpack(File zip, File dir) throws IOException {
        File part = new File(dir.getPath() + ".part");
        remove(part);
        if (!part.mkdirs()) throw new IOException("No room for the update");
        try {
            String root = part.getCanonicalPath() + File.separator;
            byte[] buf = new byte[64 * 1024];
            long total = 0;
            int files = 0;
            try (ZipInputStream in = new ZipInputStream(new FileInputStream(zip))) {
                for (ZipEntry e; (e = in.getNextEntry()) != null; ) {
                    File to = new File(part, e.getName());
                    if (!(to.getCanonicalPath() + File.separator).startsWith(root)) throw new IOException("A file outside the bundle");
                    if (++files > MAX_FILES) throw new IOException("Too many files");
                    if (e.isDirectory()) { to.mkdirs(); continue; }
                    File up = to.getParentFile();
                    if (!up.isDirectory() && !up.mkdirs()) throw new IOException("No room for the update");
                    try (OutputStream out = new FileOutputStream(to)) {
                        for (int n; (n = in.read(buf)) > 0; ) {
                            if ((total += n) > MAX_UNPACKED) throw new IOException("Too large");
                            out.write(buf, 0, n);
                        }
                    }
                }
            }
            if (!new File(part, "index.html").isFile()) throw new IOException("No game in the bundle");
            remove(dir);
            if (!part.renameTo(dir)) throw new IOException("Couldn't keep the update");
        } finally {
            remove(part); // gone already if it was renamed
        }
    }

    static void remove(File f) {
        File[] in = f.listFiles();
        if (in != null) for (File x : in) remove(x);
        f.delete();
    }

    static String hex(MessageDigest md) {
        StringBuilder s = new StringBuilder();
        for (byte x : md.digest()) s.append(String.format(Locale.ROOT, "%02x", x));
        return s.toString();
    }
}
