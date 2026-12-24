package com.arpixelgram.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/**
 * Telegram jaisi chhoti "Pixelgram active" notification wali service.
 * Iske chalte app recents se hatane par bhi phone (Oppo/Vivo/Xiaomi) app ko
 * poora band nahi karta, isliye message aur call ke notification aate rehte hain.
 */
public class KeepAliveService extends Service {
    public static final String CHANNEL_ID = "ar_pixelgram_active_v1";
    public static final int NOTIF_ID = 9911;
    static final String PREFS = "ar_pixelgram_keepalive";
    static final String KEY_HIDDEN = "hidden";
    private static final String EXTRA_RESHOW = "reshow";
    private static final String EXTRA_QUIET = "quiet";
    /** Service abhi chal rahi hai (aur notification ek baar dikh chuki hai). */
    private static volatile boolean running = false;

    /** Service chalu rakho, notification dobara mat dikhao (push, boot, recents). */
    public static void start(Context context) {
        start(context, false);
    }

    /**
     * reshow=true sirf tab jab user ne app khud khola ho: tabhi "Pixelgram active"
     * dobara dikhe. User ne notification hata di ho to baaki kisi bhi wajah se
     * wo wapas nahi aati, service chupchap chalti rehti hai.
     */
    public static void start(Context context, boolean reshow) {
        try {
            android.content.SharedPreferences sp = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            if (reshow) sp.edit().putBoolean(KEY_HIDDEN, false).apply();
            boolean hidden = !reshow && sp.getBoolean(KEY_HIDDEN, false);
            if (running && !reshow) return; // pehle se chal rahi hai: kuch dobara post mat karo
            Intent i = new Intent(context, KeepAliveService.class);
            if (hidden) {
                // Notification ke bina chupchap chalao (phone mana kare to koi baat nahi).
                i.putExtra(EXTRA_QUIET, true);
                try { context.startService(i); } catch (Exception ignored) { }
                return;
            }
            i.putExtra(EXTRA_RESHOW, reshow);
            ContextCompat.startForegroundService(context, i);
        } catch (Exception ignored) {
        }
    }

    /** User ne "Pixelgram active" notification swipe karke hata di. */
    static void markHidden(Context context) {
        try {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit().putBoolean(KEY_HIDDEN, true).apply();
        } catch (Exception ignored) { }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        boolean hidden = getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean(KEY_HIDDEN, false);
        boolean quiet = intent != null ? intent.getBooleanExtra(EXTRA_QUIET, false) : hidden;
        boolean reshow = intent != null && intent.getBooleanExtra(EXTRA_RESHOW, false);
        if (quiet) {
            running = true;
            return START_STICKY;
        }
        if (running && !reshow) return START_STICKY;
        try {
            Notification n = buildNotification();
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING);
            } else {
                startForeground(NOTIF_ID, n);
            }
            running = true;
        } catch (Exception e) {
            stopSelf();
            return START_NOT_STICKY;
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        super.onDestroy();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // App recents se hataya gaya: service ko dobara chalu rakho.
        super.onTaskRemoved(rootIntent);
        start(getApplicationContext());
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null || nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel ch = new NotificationChannel(
            CHANNEL_ID, "Pixelgram active", NotificationManager.IMPORTANCE_MIN);
        ch.setDescription("App band hone par bhi message aur call aate rahein");
        ch.setShowBadge(false);
        ch.setSound(null, null);
        ch.enableVibration(false);
        nm.createNotificationChannel(ch);
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT
            | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(this, 9911, open, piFlags);
        Intent dismiss = new Intent(this, KeepAliveDismissReceiver.class);
        PendingIntent del = PendingIntent.getBroadcast(this, 9912, dismiss, piFlags);
        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("Pixelgram active")
            .setContentText("Messages aur calls ke liye taiyaar")
            .setContentIntent(pi)
            .setDeleteIntent(del)
            .setOngoing(false)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setShowWhen(false)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
