package com.arpixelgram.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.util.Log;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONArray;
import org.json.JSONObject;
import org.vosk.Model;
import org.vosk.Recognizer;
import org.vosk.android.RecognitionListener;
import org.vosk.android.SpeechService;

/**
 * Pixelgram AI ka "AI" wake word — bina tick ke.
 * Phone ka Google speech engine har baar mic kholte waqt beep bajata hai, isliye background me
 * sunne ke liye ye offline Vosk engine use hota hai: mic ek hi baar khulta hai, koi awaaz nahi
 * aati, internet nahi chahiye. Sirf "a i" / "hey a i" / "hello pixel gram" pehchanne ke liye
 * chhoti grammar di hai, baaki sab "[unk]" ban jaata hai. Model (~37MB) pehli baar ek hi baar
 * download hota hai. App background me jaate hi mic band.
 */
@CapacitorPlugin(name = "WakeWord")
public class WakeWordPlugin extends Plugin {
    private static final String TAG = "WakeWord";
    private static final String MODEL_URL = "https://alphacephei.com/vosk/models/vosk-model-small-en-in-0.4.zip";
    private static final String MODEL_DIR = "vosk-en-in-0.4";
    private static final String GRAMMAR = "[\"a i\", \"hey a i\", \"hello pixel gram\", \"eye\", \"[unk]\"]";

    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private static Model model;
    private SpeechService service;
    private Recognizer recognizer;
    private volatile boolean wanted = false;
    private volatile boolean downloading = false;

    private File modelRoot() { return new File(getContext().getFilesDir(), MODEL_DIR); }
    private boolean modelReady() { return new File(modelRoot(), ".ready").exists(); }

    @PluginMethod
    public void start(PluginCall call) {
        wanted = true;
        worker.execute(this::startNow);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        wanted = false;
        worker.execute(() -> { stopNow(); call.resolve(); });
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("ready", modelReady());
        ret.put("downloading", downloading);
        ret.put("listening", service != null);
        call.resolve(ret);
    }

    private void emitState(String state) {
        JSObject ev = new JSObject();
        ev.put("state", state);
        notifyListeners("state", ev);
    }

    private void startNow() {
        if (!wanted || service != null) return;
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            emitState("no-permission");
            return;
        }
        if (!modelReady()) { downloadModel(); return; }
        try {
            if (model == null) model = new Model(modelRoot().getAbsolutePath());
            recognizer = new Recognizer(model, 16000.0f, GRAMMAR);
            recognizer.setWords(true);
            try { recognizer.setEndpointerDelays(5.0f, 0.35f, 8.0f); } catch (Throwable ignored) {}
            service = new SpeechService(recognizer, 16000.0f);
            service.startListening(listener);
            emitState("listening");
        } catch (Throwable e) {
            Log.w(TAG, "start failed", e);
            stopNow();
            emitState("error");
        }
    }

    private void stopNow() {
        SpeechService s = service;
        service = null;
        if (s != null) {
            try { s.stop(); } catch (Throwable ignored) {}
            try { s.shutdown(); } catch (Throwable ignored) {}
        }
        Recognizer r = recognizer;
        recognizer = null;
        if (r != null) { try { r.close(); } catch (Throwable ignored) {} }
    }

    private void handle(String json) {
        try {
            JSONObject o = new JSONObject(json);
            String text = o.optString("text", "");
            if (text.isEmpty()) return;
            JSArray words = new JSArray();
            JSONArray res = o.optJSONArray("result");
            if (res != null) {
                for (int i = 0; i < res.length(); i++) {
                    JSONObject w = res.getJSONObject(i);
                    JSObject x = new JSObject();
                    x.put("word", w.optString("word", ""));
                    x.put("conf", w.optDouble("conf", 1.0));
                    words.put(x);
                }
            }
            JSObject ev = new JSObject();
            ev.put("text", text);
            ev.put("words", words);
            notifyListeners("result", ev);
        } catch (Exception e) {
            Log.w(TAG, "bad result", e);
        }
    }

    private final RecognitionListener listener = new RecognitionListener() {
        @Override public void onPartialResult(String hypothesis) {}
        @Override public void onResult(String hypothesis) { handle(hypothesis); }
        @Override public void onFinalResult(String hypothesis) { handle(hypothesis); }
        @Override public void onError(Exception e) {
            Log.w(TAG, "listen error", e);
            worker.execute(() -> {
                stopNow();
                try { Thread.sleep(1000); } catch (InterruptedException ignored) {}
                startNow();
            });
        }
        @Override public void onTimeout() {}
    };

    /** Model ek hi baar download + unzip (alag thread me, taaki stop() kabhi na ruke). */
    private synchronized void downloadModel() {
        if (downloading || modelReady()) return;
        downloading = true;
        emitState("downloading");
        new Thread(() -> {
            File zip = new File(getContext().getCacheDir(), "vosk-model.zip");
            File tmp = new File(getContext().getFilesDir(), MODEL_DIR + ".tmp");
            boolean ok = false;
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
                deleteTree(tmp);
                tmp.mkdirs();
                String base = tmp.getCanonicalPath() + File.separator;
                try (ZipInputStream zin = new ZipInputStream(new BufferedInputStream(new java.io.FileInputStream(zip)))) {
                    ZipEntry e;
                    byte[] buf = new byte[64 * 1024];
                    while ((e = zin.getNextEntry()) != null) {
                        String name = e.getName();
                        int slash = name.indexOf('/');
                        if (slash < 0) continue; // sirf top folder ke andar ki files
                        String rel = name.substring(slash + 1);
                        if (rel.isEmpty()) continue;
                        File f = new File(tmp, rel);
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
                File root = modelRoot();
                deleteTree(root);
                if (!tmp.renameTo(root)) throw new Exception("rename failed");
                new File(root, ".ready").createNewFile();
                ok = true;
            } catch (Throwable t) {
                Log.w(TAG, "model download failed", t);
                deleteTree(tmp);
            } finally {
                zip.delete();
                downloading = false;
            }
            if (ok) {
                emitState("ready");
                worker.execute(this::startNow);
            } else {
                emitState("download-failed");
            }
        }, "WakeWordModel").start();
    }

    private static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        f.delete();
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        worker.execute(this::stopNow); // background me mic band
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (wanted) worker.execute(this::startNow);
    }

    @Override
    protected void handleOnDestroy() {
        wanted = false;
        worker.execute(this::stopNow);
        super.handleOnDestroy();
    }
}
