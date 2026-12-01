package com.arpixelgram.app;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * "AI" wake word ka offline Hindi model (Vosk small-hi): ek baar download + unzip.
 * Plain Java (Android ke bina) taaki computer par bhi test ho sake.
 */
final class WakeModelStore {
    static final String MODEL_URL = "https://alphacephei.com/vosk/models/vosk-model-small-hi-0.22.zip";
    static final String MODEL_DIR = "vosk-hi-0.22";
    /** Purane builds ke model - jagah khali karne ke liye hata dete hain. */
    static final String[] OLD_DIRS = { "vosk-en-in-0.4" };
    /**
     * Grammar (Devanagari): "AI" aur "hello pixel gram" pehchanne ke liye; "aai", "aaye", "e",
     * "hai", "haay" jaise milte-julte shabd jaan-boojh kar rakhe hain taaki aam baat "AI" na bane.
     */
    static final String GRAMMAR = "[\"\u090f\u0906\u0908\", \"\u090f \u0906\u0908\", \"\u0939\u0947 \u090f\u0906\u0908\", "
        + "\"\u0939\u0947\u0932\u094b \u092a\u093f\u0915\u094d\u0938\u0932 \u0917\u094d\u0930\u093e\u092e\", "
        + "\"\u0906\u0908\", \"\u0906\u090f\", \"\u090f\", \"\u0939\u0948\", \"\u0939\u093e\u092f\", \"[unk]\"]";

    private WakeModelStore() {}

    static File root(File filesDir) { return new File(filesDir, MODEL_DIR); }

    static boolean ready(File filesDir) { return new File(root(filesDir), ".ready").exists(); }

    static void removeOld(File filesDir) {
        for (String d : OLD_DIRS) deleteTree(new File(filesDir, d));
    }

    /** Download + unzip; poora ho jaye tabhi ".ready" banta hai. */
    static void download(File filesDir, File cacheDir) throws Exception {
        File zip = new File(cacheDir, "vosk-model.zip");
        File tmp = new File(filesDir, MODEL_DIR + ".tmp");
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(MODEL_URL).openConnection();
            c.setConnectTimeout(20000);
            c.setReadTimeout(30000);
            c.setInstanceFollowRedirects(true);
            if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
            try (InputStream in = new BufferedInputStream(c.getInputStream()); OutputStream out = new FileOutputStream(zip)) {
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            unzip(zip, tmp);
            File root = root(filesDir);
            deleteTree(root);
            if (!tmp.renameTo(root)) throw new Exception("rename failed");
            if (!new File(root, ".ready").createNewFile()) throw new Exception("marker failed");
        } catch (Exception e) {
            deleteTree(tmp);
            throw e;
        } finally {
            zip.delete();
        }
    }

    /** Zip ke top folder ke andar ki files seedhe `dest` me (zip-slip se bachav). */
    static void unzip(File zip, File dest) throws Exception {
        deleteTree(dest);
        dest.mkdirs();
        String base = dest.getCanonicalPath() + File.separator;
        try (ZipInputStream zin = new ZipInputStream(new BufferedInputStream(new FileInputStream(zip)))) {
            ZipEntry e;
            byte[] buf = new byte[64 * 1024];
            while ((e = zin.getNextEntry()) != null) {
                String name = e.getName();
                int slash = name.indexOf('/');
                if (slash < 0) continue;
                String rel = name.substring(slash + 1);
                if (rel.isEmpty()) continue;
                File f = new File(dest, rel);
                if (!f.getCanonicalPath().startsWith(base)) continue;
                if (e.isDirectory()) { f.mkdirs(); continue; }
                File p = f.getParentFile();
                if (p != null) p.mkdirs();
                try (OutputStream out = new FileOutputStream(f)) {
                    int n;
                    while ((n = zin.read(buf)) > 0) out.write(buf, 0, n);
                }
            }
        }
    }

    static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        f.delete();
    }
}
