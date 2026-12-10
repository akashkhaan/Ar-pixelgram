package com.arpixelgram.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioManager;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Pixelgram AI ka wake-listener baar-baar mic start karta hai aur phone ka speech engine har
 * baar "tick" beep bajata hai. Ye plugin sirf us dauraan beep wali streams ko chup karta hai
 * (jab app me koi awaaz nahi chal rahi) aur baad me waise hi wapas kar deta hai.
 * Sirf wahi stream wapas kholta hai jo isne khud band ki thi.
 */
@CapacitorPlugin(name = "QuietMic")
public class QuietMicPlugin extends Plugin {
    private static final String PREFS = "quiet_mic";
    private static final String KEY = "muted_mask";
    private static final String KEY_VOL = "vol_mask";
    private static final String VOL_PREFIX = "vol_";
    // Speech engine ka "tick" alag phones par alag stream par bajta hai, isliye sab beep wali
    // streams chup karte hain. Index 4 = STREAM_ACCESSIBILITY (API 26+).
    private static final int[] STREAMS = {
        AudioManager.STREAM_MUSIC,
        AudioManager.STREAM_SYSTEM,
        AudioManager.STREAM_NOTIFICATION,
        AudioManager.STREAM_ALARM,
        10
    };

    private AudioManager audio() {
        return (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    @Override
    public void load() {
        // Agar app pichhli baar chup halat me band hui thi to awaaz wapas khol do.
        restoreNow();
    }

    private synchronized void quietNow() {
        if (Build.VERSION.SDK_INT < 23) return;
        AudioManager am = audio();
        if (am == null) return;
        SharedPreferences p = prefs();
        int mask = p.getInt(KEY, 0);
        int volMask = p.getInt(KEY_VOL, 0);
        SharedPreferences.Editor ed = p.edit();
        for (int i = 0; i < STREAMS.length; i++) {
            if ((mask & (1 << i)) != 0 || (volMask & (1 << i)) != 0) continue;
            int st = STREAMS[i];
            if (st == 10 && Build.VERSION.SDK_INT < 26) continue;
            try {
                if (am.isStreamMute(st) || am.getStreamVolume(st) == 0) continue; // pehle se chup — mat chhedo
            } catch (Exception e) { continue; }
            boolean muted = false;
            try {
                am.adjustStreamVolume(st, AudioManager.ADJUST_MUTE, 0);
                muted = am.isStreamMute(st) || am.getStreamVolume(st) == 0;
            } catch (Exception ignored) {}
            if (muted) { mask |= (1 << i); continue; }
            // Kai phones par SYSTEM/NOTIFICATION ring stream se jude hote hain aur mute
            // SecurityException deta hai (isi wajah se tick aata tha). Volume 0 karke chup karo.
            try {
                int old = am.getStreamVolume(st);
                am.setStreamVolume(st, 0, 0);
                if (am.getStreamVolume(st) == 0) {
                    volMask |= (1 << i);
                    ed.putInt(VOL_PREFIX + i, old);
                }
            } catch (Exception ignored) {}
        }
        ed.putInt(KEY, mask).putInt(KEY_VOL, volMask).apply();
    }

    private synchronized void restoreNow() {
        if (Build.VERSION.SDK_INT < 23) return;
        SharedPreferences p = prefs();
        int mask = p.getInt(KEY, 0);
        int volMask = p.getInt(KEY_VOL, 0);
        if (mask == 0 && volMask == 0) return;
        AudioManager am = audio();
        SharedPreferences.Editor ed = p.edit();
        if (am != null) {
            for (int i = 0; i < STREAMS.length; i++) {
                if ((mask & (1 << i)) != 0) {
                    try { am.adjustStreamVolume(STREAMS[i], AudioManager.ADJUST_UNMUTE, 0); } catch (Exception ignored) {}
                }
                if ((volMask & (1 << i)) != 0) {
                    try { am.setStreamVolume(STREAMS[i], p.getInt(VOL_PREFIX + i, 1), 0); } catch (Exception ignored) {}
                    ed.remove(VOL_PREFIX + i);
                }
            }
        }
        ed.putInt(KEY, 0).putInt(KEY_VOL, 0).apply();
    }

    @PluginMethod
    public void quiet(PluginCall call) {
        quietNow();
        call.resolve();
    }

    @PluginMethod
    public void restore(PluginCall call) {
        restoreNow();
        call.resolve();
    }

    @PluginMethod
    public void isMediaPlaying(PluginCall call) {
        boolean playing = false;
        try {
            AudioManager am = audio();
            playing = am != null && am.isMusicActive();
        } catch (Exception ignored) {}
        JSObject ret = new JSObject();
        ret.put("playing", playing);
        call.resolve(ret);
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        restoreNow();
    }

    @Override
    protected void handleOnDestroy() {
        restoreNow();
        super.handleOnDestroy();
    }
}
