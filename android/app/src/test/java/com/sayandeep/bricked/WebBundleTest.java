package com.sayandeep.bricked;

import static org.junit.Assert.*;

import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

public class WebBundleTest {
    @Rule public TemporaryFolder tmp = new TemporaryFolder();

    private File zip(String... names) throws IOException {
        File f = tmp.newFile();
        try (ZipOutputStream z = new ZipOutputStream(new FileOutputStream(f))) {
            for (String n : names) { z.putNextEntry(new ZipEntry(n)); z.write(n.getBytes()); z.closeEntry(); }
        }
        return f;
    }

    @Test public void onlyThisKeyVersionLevelAndFile() throws Exception {
        KeyPairGenerator g = KeyPairGenerator.getInstance("RSA");
        g.initialize(2048);
        KeyPair ours = g.generateKeyPair(), theirs = g.generateKeyPair();
        Signature s = Signature.getInstance("SHA256withRSA");
        s.initSign(ours.getPrivate());
        s.update(WebBundle.statement(1, "0.3.2", "aa"));
        byte[] sig = s.sign();
        assertTrue(WebBundle.signedBy(ours.getPublic(), 1, "0.3.2", "aa", sig));
        assertFalse(WebBundle.signedBy(theirs.getPublic(), 1, "0.3.2", "aa", sig));
        assertFalse(WebBundle.signedBy(ours.getPublic(), 2, "0.3.2", "aa", sig));
        assertFalse(WebBundle.signedBy(ours.getPublic(), 1, "0.3.3", "aa", sig));
        assertFalse(WebBundle.signedBy(ours.getPublic(), 1, "0.3.2", "ab", sig));
        assertFalse(WebBundle.signedBy(ours.getPublic(), 1, "0.3.2", "aa", new byte[0]));
    }

    @Test public void newer() {
        assertTrue(WebBundle.newer("0.3.2", "0.3.1"));
        assertTrue(WebBundle.newer("0.10.0", "0.9.9"));
        assertFalse(WebBundle.newer("0.3.1", "0.3.1"));
        assertFalse(WebBundle.newer("0.3.0", "0.3.1"));
        assertFalse(WebBundle.newer("../x", "0.3.1"));
        assertFalse(WebBundle.newer("0.3.2", ""));
    }

    @Test public void unpacks() throws Exception {
        File dir = new File(tmp.getRoot(), "web/0.3.2");
        WebBundle.unpack(zip("index.html", "assets/a.js"), dir);
        assertEquals("assets/a.js", new String(Files.readAllBytes(new File(dir, "assets/a.js").toPath())));
        assertFalse(new File(dir.getPath() + ".part").exists());
    }

    @Test public void refusesFilesOutsideAndBundlesWithoutAGame() throws Exception {
        File dir = new File(tmp.getRoot(), "web/0.3.2");
        assertThrows(IOException.class, () -> WebBundle.unpack(zip("index.html", "../../evil.txt"), dir));
        assertThrows(IOException.class, () -> WebBundle.unpack(zip("a.js"), dir));
        assertFalse(dir.exists());
        assertFalse(new File(tmp.getRoot(), "evil.txt").exists());
    }
}
