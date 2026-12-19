package com.arpixelgram.app;

import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import androidx.core.app.NotificationCompat;

/**
 * Upload notification ka malik.
 * - Upload chalte waqt notification hata nahi sakte: swipe/Clear all karne par
 *   ye receiver use turant wapas laga deta hai (Android 14+ par bhi).
 * - Notification par tap karne se app khulta hai aur wahi page dikhta hai
 *   (upload ke baad naya reel / post / video).
 */
public class UploadNotificationReceiver extends BroadcastReceiver {
    public static final String ACTION_DISMISSED = "com.arpixelgram.app.UPLOAD_NOTIFICATION_DISMISSED";
    static final String TAG = "upload_progress";
    static final int ID = 8888;

    private static volatile boolean active = false;
    private static volatile int lastProgress = 0;
    private static volatile String lastTitle = "Uploading...";
    private static volatile String lastBody = "";
    private static volatile String lastUrl = "/";
    private static volatile long lastUpdateAt = 0;
    private static final Object LOCK = new Object();
    private static final Handler GUARD = new Handler(Looper.getMainLooper());
    private static volatile Context appContext;
    /** Upload chalte waqt har ~0.7s check: notification hata diya gaya ho to wapas lagao. */
    private static final Runnable GUARD_TICK = new Runnable() {
        @Override public void run() {
            if (!active) return;
            // App ne 10 min tak koi update nahi bheja (upload atak gaya) to zabardasti mat rakho.
            if (SystemClock.uptimeMillis() - lastUpdateAt > 10 * 60 * 1000L) return;
            repostIfMissing();
            GUARD.postDelayed(this, 700);
        }
    };

    private static void repostIfMissing() {
        Context c = appContext;
        if (c == null) return;
        synchronized (LOCK) {
            if (!active) return;
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null || BackgroundUploadService.isShowing(nm, TAG, ID)) return;
        }
        show(c, lastProgress, lastTitle, lastBody, lastUrl, "uploading", false);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !ACTION_DISMISSED.equals(intent.getAction())) return;
        if (active) {
            appContext = context.getApplicationContext();
            show(context, lastProgress, lastTitle, lastBody, lastUrl, "uploading", false);
            GUARD.postDelayed(UploadNotificationReceiver::repostIfMissing, 250);
            GUARD.postDelayed(UploadNotificationReceiver::repostIfMissing, 900);
        }
    }

    /** App band ho gaya to upload bhi ruk gaya — atka hua notification hata do. */
    public static void clearIfActive(Context context) {
        synchronized (LOCK) {
        if (!active) return;
        active = false;
        GUARD.removeCallbacks(GUARD_TICK);
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(TAG, ID);
        } catch (Exception ignored) {}
        }
    }

    /** state: "uploading" | "complete" | "error" */
    public static void show(Context context, int progress, String title, String body, String url, String state) {
        show(context, progress, title, body, url, state, true);
    }

    private static void show(Context context, int progress, String title, String body, String url, String state, boolean fromApp) {
        synchronized (LOCK) {
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;

            boolean uploading = state == null || "uploading".equals(state);
            boolean complete = "complete".equals(state);
            String target = (url != null && url.startsWith("/")) ? url : "/";
            int p = Math.max(0, Math.min(100, progress));

            // Watchdog ka repost tab tak hi jab upload abhi bhi chal raha ho.
            if (!fromApp && !active) return;
            boolean wasActive = active;
            active = uploading;
            appContext = context.getApplicationContext();
            if (uploading && fromApp) lastUpdateAt = SystemClock.uptimeMillis();
            if (uploading && (fromApp || !wasActive)) {
                GUARD.removeCallbacks(GUARD_TICK);
                GUARD.postDelayed(GUARD_TICK, 700);
            }
            if (!uploading) GUARD.removeCallbacks(GUARD_TICK);
            if (uploading) {
                lastProgress = p;
                lastTitle = title;
                lastBody = body;
                lastUrl = target;
            }

            // Tap → app khule aur ye page dikhe
            Intent open = new Intent(context, MainActivity.class);
            open.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
            open.putExtra("notifUrl", target);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent contentPi = PendingIntent.getActivity(context, ID, open, flags);

            String channel = uploading ? MainActivity.CHANNEL_UPLOADS : MainActivity.CHANNEL_ALERTS;
            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, channel)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title != null ? title : (complete ? "Upload Complete! 🎉" : uploading ? "Uploading..." : "Upload Failed"))
                .setContentText(body != null ? body : (p + "%"))
                .setContentIntent(contentPi)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOnlyAlertOnce(uploading)
                .setOngoing(uploading)
                .setAutoCancel(!uploading)
                .setPriority(uploading ? NotificationCompat.PRIORITY_LOW : NotificationCompat.PRIORITY_HIGH);

            if (uploading) {
                builder.setCategory(NotificationCompat.CATEGORY_PROGRESS);
                builder.setProgress(100, p, false);
                // Hatane ki koshish → receiver wapas dikha dega
                Intent dismissed = new Intent(context, UploadNotificationReceiver.class);
                dismissed.setAction(ACTION_DISMISSED);
                PendingIntent deletePi = PendingIntent.getBroadcast(context, ID + 1, dismissed, flags);
                builder.setDeleteIntent(deletePi);
            }

            android.app.Notification built = builder.build();
            if (uploading) built.flags |= android.app.Notification.FLAG_NO_CLEAR | android.app.Notification.FLAG_ONGOING_EVENT;
            nm.notify(TAG, ID, built);
        } catch (Exception e) {
            e.printStackTrace();
        }
        }
    }
}
