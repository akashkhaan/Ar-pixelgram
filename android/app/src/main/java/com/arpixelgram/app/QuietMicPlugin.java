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
    private static final int[] STREAMS = {
        AudioManager.STREAM_MUSIC,
        AudioManager.STREAM_SYSTEM,
        AudioManager.STREAM_NOTIFICATION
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
        int mask = prefs().getInt(KEY, 0);
        for (int i = 0; i < STREAMS.length; i++) {
            if ((mask & (1 << i)) != 0) continue;
            try {
                if (am.isStreamMute(STREAMS[i])) continue; // user ne khud band rakhi hai — mat chhedo
                am.adjustStreamVolume(STREAMS[i], AudioManager.ADJUST_MUTE, 0);
                mask |= (1 << i);
            } catch (Exception ignored) {}
        }
        prefs().edit().putInt(KEY, mask).apply();
    }

    private synchronized void restoreNow() {
        if (Build.VERSION.SDK_INT < 23) return;
        int mask = prefs().getInt(KEY, 0);
        if (mask == 0) return;
        AudioManager am = audio();
        if (am != null) {
            for (int i = 0; i < STREAMS.length; i++) {
                if ((mask & (1 << i)) == 0) continue;
                try {
                    am.adjustStreamVolume(STREAMS[i], AudioManager.ADJUST_UNMUTE, 0);
                } catch (Exception ignored) {}
            }
        }
        prefs().edit().putInt(KEY, 0).apply();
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
