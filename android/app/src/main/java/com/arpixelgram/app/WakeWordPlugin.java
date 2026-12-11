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
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;
import org.vosk.Model;
import org.vosk.Recognizer;
import org.vosk.android.RecognitionListener;
import org.vosk.android.SpeechService;

/**
 * Pixelgram AI ka "AI" wake word - bina tick ke.
 * Phone ka Google speech engine har baar mic kholte waqt beep bajata hai, isliye background me
 * sunne ke liye ye offline Vosk engine use hota hai: mic ek hi baar khulta hai, koi awaaz nahi
 * aati, internet nahi chahiye. Hindi model + chhoti grammar (WakeModelStore) sirf "AI" /
 * "hello pixelgram" pehchanti hai. Model (~44MB) pehli baar ek hi baar download hota hai. App background me jaate hi mic band.
 */
@CapacitorPlugin(name = "WakeWord")
public class WakeWordPlugin extends Plugin {
    private static final String TAG = "WakeWord";
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private static Model model;
    private SpeechService service;
    private Recognizer recognizer;
    private volatile boolean wanted = false;
    private volatile boolean downloading = false;
    /** "wake" = sirf "AI" grammar; "talk" = AI khula hai, poori baat lagatar suno (mic band nahi hota, koi tick nahi). */
    private volatile String mode = "wake";
    private volatile String runningMode = null;

    private File modelRoot() { return WakeModelStore.root(getContext().getFilesDir()); }
    private boolean modelReady() { return WakeModelStore.ready(getContext().getFilesDir()); }

    @PluginMethod
    public void start(PluginCall call) {
        final String m = "talk".equals(call.getString("mode", "wake")) ? "talk" : "wake";
        wanted = true;
        mode = m;
        worker.execute(() -> {
            if (service != null && !m.equals(runningMode)) stopNow();
            startNow();
        });
        call.resolve();
    }

    /** AI bolte waqt mic ka sunna roko (apni hi awaaz na sune); mic khula rehta hai. */
    @PluginMethod
    public void pause(PluginCall call) {
        final boolean p = Boolean.TRUE.equals(call.getBoolean("paused", true));
        worker.execute(() -> {
            SpeechService sv = service;
            if (sv != null) { try { sv.setPause(p); } catch (Throwable ignored) {} }
            if (!p) {
                Recognizer r = recognizer;
                if (r != null) { try { r.reset(); } catch (Throwable ignored) {} }
            }
        });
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
        ret.put("mode", runningMode);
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
            final boolean talk = "talk".equals(mode);
            if (talk) {
                recognizer = new Recognizer(model, 16000.0f);
                try { recognizer.setEndpointerDelays(10.0f, 0.8f, 20.0f); } catch (Throwable ignored) {}
            } else {
                recognizer = new Recognizer(model, 16000.0f, WakeModelStore.GRAMMAR);
                recognizer.setWords(true);
                try { recognizer.setEndpointerDelays(5.0f, 0.35f, 8.0f); } catch (Throwable ignored) {}
            }
            service = new SpeechService(recognizer, 16000.0f);
            service.startListening(listener);
            runningMode = mode;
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
        runningMode = null;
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
            ev.put("mode", runningMode);
            notifyListeners("result", ev);
        } catch (Exception e) {
            Log.w(TAG, "bad result", e);
        }
    }

    private final RecognitionListener listener = new RecognitionListener() {
        @Override public void onPartialResult(String hypothesis) {
            if (!"talk".equals(runningMode)) return;
            try {
                String t = new JSONObject(hypothesis).optString("partial", "");
                if (t.isEmpty()) return;
                JSObject ev = new JSObject();
                ev.put("text", t);
                notifyListeners("partial", ev);
            } catch (Exception ignored) {}
        }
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
        final java.io.File files = getContext().getFilesDir();
        final java.io.File cache = getContext().getCacheDir();
        new Thread(() -> {
            boolean ok = false;
            try {
                WakeModelStore.removeOld(files);
                WakeModelStore.download(files, cache);
                ok = true;
            } catch (Throwable t) {
                Log.w(TAG, "model download failed", t);
            } finally {
                downloading = false;
            }
            if (ok) {
                emitState("ready");
                worker.execute(this::startNow);
            } else {
                emitState("download-failed");
                // net na ho to thodi der baad phir koshish
                try { Thread.sleep(30000); } catch (InterruptedException ignored) {}
                if (wanted) worker.execute(this::startNow);
            }
        }, "WakeWordModel").start();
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
