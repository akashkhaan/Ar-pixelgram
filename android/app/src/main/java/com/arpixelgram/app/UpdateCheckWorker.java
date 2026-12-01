package com.arpixelgram.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;

/**
 * App band ho tab bhi har ~15 minute (Android ka minimum) public
 * "pixelgram-updates" repo me naya version dekhta hai. Naya mile to
 * "Naya update aaya hai" notification; tap karte hi app khulta hai aur
 * update screen aa jaati hai. Har version ke liye ek hi baar notification.
 */
public class UpdateCheckWorker extends Worker {
    private static final String WORK_NAME = "pixelgram-update-check";
    private static final String CHANNEL_UPDATES = "ar_pixelgram_updates_v1";
    private static final int NOTIF_ID = 7788;
    private static final String MANIFEST_API =
        "https://api.github.com/repos/akashkhaan/pixelgram-updates/contents/version.json?ref=main";
    private static final String MANIFEST_RAW =
        "https://raw.githubusercontent.com/akashkhaan/pixelgram-updates/main/version.json";

    public UpdateCheckWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    public static void schedule(Context context) {
        try {
            Constraints constraints = new Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build();
            PeriodicWorkRequest req = new PeriodicWorkRequest.Builder(UpdateCheckWorker.class, 15, TimeUnit.MINUTES)
                .setConstraints(constraints)
                .build();
            WorkManager.getInstance(context.getApplicationContext())
                .enqueueUniquePeriodicWork(WORK_NAME, ExistingPeriodicWorkPolicy.KEEP, req);
        } catch (Throwable t) {
            android.util.Log.w("ArPixelgram", "Update check schedule failed: " + t.getMessage());
        }
    }

    private static String get(String url, String accept) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        try {
            c.setConnectTimeout(15000);
            c.setReadTimeout(20000);
            c.setUseCaches(false);
            c.setRequestProperty("Cache-Control", "no-cache");
            if (accept != null) c.setRequestProperty("Accept", accept);
            if (c.getResponseCode() != 200) throw new IllegalStateException("HTTP " + c.getResponseCode());
            try (InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buf = new byte[8192]; int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    if (out.size() > 512 * 1024) throw new IllegalStateException("Manifest too large");
                }
                return out.toString("UTF-8");
            }
        } finally {
            c.disconnect();
        }
    }

    private static JSONObject fetchManifest() throws Exception {
        try {
            return new JSONObject(get(MANIFEST_API, "application/vnd.github.raw+json"));
        } catch (Exception e) {
            return new JSONObject(get(MANIFEST_RAW + "?t=" + System.currentTimeMillis(), null));
        }
    }

    @SuppressWarnings("deprecation")
    private long installedVersionCode() throws Exception {
        PackageInfo info = getApplicationContext().getPackageManager()
            .getPackageInfo(getApplicationContext().getPackageName(), 0);
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? info.getLongVersionCode() : info.versionCode;
    }

    @NonNull
    @Override
    public Result doWork() {
        try {
            JSONObject m = fetchManifest();
            long latest = m.optLong("versionCode", 0);
            if (latest <= installedVersionCode()) return Result.success();

            SharedPreferences prefs = getApplicationContext().getSharedPreferences("ar_pixelgram_update", Context.MODE_PRIVATE);
            if (prefs.getLong("notified_version", 0) >= latest) return Result.success();

            String name = m.optString("versionName", String.valueOf(latest));
            String first = "";
            if (m.optJSONArray("notes") != null && m.optJSONArray("notes").length() > 0)
                first = m.optJSONArray("notes").optString(0, "");
            notifyUpdate(name, first);
            prefs.edit().putLong("notified_version", latest).apply();
        } catch (Exception e) {
            android.util.Log.w("ArPixelgram", "Update check failed: " + e.getMessage());
        }
        return Result.success();
    }

    private void notifyUpdate(String versionName, String firstNote) {
        Context ctx = getApplicationContext();
        if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = ctx.getSystemService(NotificationManager.class);
            if (nm != null && nm.getNotificationChannel(CHANNEL_UPDATES) == null) {
                NotificationChannel ch = new NotificationChannel(CHANNEL_UPDATES, "App updates", NotificationManager.IMPORTANCE_DEFAULT);
                ch.setDescription("Pixelgram ka naya version aane par");
                nm.createNotificationChannel(ch);
            }
        }
        Intent open = new Intent(ctx, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        open.putExtra("openUpdate", true);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
        PendingIntent pi = PendingIntent.getActivity(ctx, NOTIF_ID, open, flags);
        String body = firstNote == null || firstNote.isEmpty()
            ? "Version " + versionName + " ready hai. Tap karke update karo."
            : firstNote + " — tap karke update karo.";
        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_UPDATES)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("Naya update aaya hai (" + versionName + ")")
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(pi)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT);
        try {
            NotificationManagerCompat.from(ctx).notify(NOTIF_ID, b.build());
        } catch (SecurityException ignored) { /* notification permission nahi */ }
    }
}
