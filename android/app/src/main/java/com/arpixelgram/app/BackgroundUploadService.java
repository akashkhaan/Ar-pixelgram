package com.arpixelgram.app;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.os.*;
import android.util.Base64;
import androidx.core.app.NotificationCompat;
import org.json.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;

/** Upload AND publish run here, not in the Activity or its suspended WebView. */
public class BackgroundUploadService extends Service {
    static volatile boolean running;
    private static final String CHANNEL = "pixelgram_background_uploads";
    private static final int NOTIFICATION_ID = 8812;
    private static final String ACTION_PROGRESS_DISMISSED = "com.arpixelgram.app.BG_UPLOAD_PROGRESS_DISMISSED";
    private volatile Notification lastProgress;
    private volatile boolean uploadingNow;
    /** Upload ke beech notification swipe karne par turant wapas laga do. */
    private final BroadcastReceiver dismissed = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) {
            ensureVisible();
            // Kuch phones turant repost ko ignore kar dete hain — thodi der baad phir lagao.
            guard.postDelayed(BackgroundUploadService.this::ensureVisible, 250);
            guard.postDelayed(BackgroundUploadService.this::ensureVisible, 900);
        }
    };
    /** Upload poora hone tak notification hamesha dikhe: hata diya to watchdog wapas laga deta hai. */
    private final Object notifLock = new Object();
    private final Handler guard = new Handler(Looper.getMainLooper());
    private final Runnable guardTick = new Runnable() {
        @Override public void run() {
            if (!uploadingNow) return;
            ensureVisible();
            guard.postDelayed(this, 700);
        }
    };
    private void ensureVisible() {
        synchronized (notifLock) {
            Notification n = lastProgress;
            if (!uploadingNow || n == null) return;
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm == null) return;
            if (isShowing(nm, null, NOTIFICATION_ID)) return;
            try { nm.notify(NOTIFICATION_ID, n); } catch (Exception ignored) {}
        }
    }
    static boolean isShowing(NotificationManager nm, String tag, int id) {
        if (Build.VERSION.SDK_INT < 23) return false;
        try {
            for (android.service.notification.StatusBarNotification s : nm.getActiveNotifications()) {
                if (s.getId() == id && (tag == null ? s.getTag() == null : tag.equals(s.getTag()))) return true;
            }
        } catch (Exception ignored) { return true; }
        return false;
    }
    /** Service shuru hone se pehle wala "Uploading (0%)" bhi hata na sake. */
    private static volatile Notification startingNotif;
    private static final Handler STARTING_GUARD = new Handler(Looper.getMainLooper());
    private static final Runnable[] STARTING_TICK = new Runnable[1];
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private PowerManager.WakeLock wake;
    private volatile boolean stopped;
    private volatile int latestStartId;
    /** Notification me side wali photo (jo upload ho raha hai uska chhota thumbnail). */
    private volatile Bitmap thumb;
    private volatile String thumbJobId;
    private volatile int lastShownProgress = -1;
    private volatile long lastShownAt;
    private Notification notification(String title, int progress, boolean terminal, String body, String url) {
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        open.putExtra("notifUrl", url);
        PendingIntent pending = PendingIntent.getActivity(this, NOTIFICATION_ID, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder n = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.mipmap.ic_launcher).setContentTitle(title).setContentText(body)
            .setContentIntent(pending).setOnlyAlertOnce(true).setOngoing(!terminal).setAutoCancel(terminal);
        Bitmap side = thumb;
        if (side != null) n.setLargeIcon(side);
        if (!terminal) {
            n.setProgress(100, Math.min(99, progress), false);
            Intent gone = new Intent(ACTION_PROGRESS_DISMISSED).setPackage(getPackageName());
            n.setDeleteIntent(PendingIntent.getBroadcast(this, NOTIFICATION_ID + 2, gone,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
            Notification built = n.build();
            built.flags |= Notification.FLAG_NO_CLEAR | Notification.FLAG_ONGOING_EVENT;
            lastProgress = built;
            return built;
        }
        return n.build();
    }
    /** Upload button dabate hi (file copy shuru hone se pehle) turant phone notification. */
    static void showStarting(Context c, String label) { showStarting(c, label, 0, true); }
    /** Taiyari (file copy) wala hissa 1–20% — upload dabate hi count chalne lage. */
    static void updateStarting(Context c, String label, int progress) {
        if (running) return;
        showStarting(c, label, Math.max(0, Math.min(STAGING_SHARE, progress)), false);
    }
    private static void showStarting(Context c, String label, int p, boolean fresh) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null || running) return; // service pehle se progress dikha raha hai
        if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(
            new NotificationChannel(CHANNEL, "Background media uploads", NotificationManager.IMPORTANCE_LOW));
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        open.putExtra("notifUrl", "/profile");
        PendingIntent pending = PendingIntent.getActivity(c, NOTIFICATION_ID, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String name = label == null || label.isEmpty() ? "Upload" : label;
        NotificationCompat.Builder n = new NotificationCompat.Builder(c, CHANNEL)
            .setSmallIcon(R.mipmap.ic_launcher).setContentTitle("Pixelgram • Uploading (" + p + "%)")
            .setContentText(name + ": " + p + "% " + bar(p))
            .setContentIntent(pending).setOnlyAlertOnce(true).setOngoing(true)
            .setProgress(100, p, p <= 0).setTimeoutAfter(15 * 60 * 1000L);
        Notification built = n.build();
        built.flags |= Notification.FLAG_NO_CLEAR | Notification.FLAG_ONGOING_EVENT;
        startingNotif = built;
        nm.notify(NOTIFICATION_ID, built);
        if (!fresh && STARTING_TICK[0] != null) return; // guard pehle se chal raha hai, sirf count badla
        final Context app = c.getApplicationContext();
        if (STARTING_TICK[0] != null) STARTING_GUARD.removeCallbacks(STARTING_TICK[0]);
        final long startedAt = SystemClock.uptimeMillis();
        STARTING_TICK[0] = new Runnable() {
            @Override public void run() {
                Notification s = startingNotif;
                if (s == null || running || SystemClock.uptimeMillis() - startedAt > 15 * 60 * 1000L) return;
                NotificationManager m = app.getSystemService(NotificationManager.class);
                if (m != null && !isShowing(m, null, NOTIFICATION_ID)) {
                    try { m.notify(NOTIFICATION_ID, s); } catch (Exception ignored) {}
                }
                STARTING_GUARD.postDelayed(this, 700);
            }
        };
        STARTING_GUARD.postDelayed(STARTING_TICK[0], 700);
    }
    /** Upload shuru hone se pehle hi fail/cancel hua to starting notification hata do. */
    static void cancelStarting(Context c) {
        startingNotif = null;
        if (STARTING_TICK[0] != null) STARTING_GUARD.removeCallbacks(STARTING_TICK[0]);
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm != null && !running) nm.cancel(NOTIFICATION_ID);
    }
    @Override public void onCreate() {
        super.onCreate();
        running = true;
        startingNotif = null;
        if (STARTING_TICK[0] != null) STARTING_GUARD.removeCallbacks(STARTING_TICK[0]);
        if (Build.VERSION.SDK_INT >= 26) getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel(CHANNEL, "Background media uploads", NotificationManager.IMPORTANCE_LOW));
        androidx.core.content.ContextCompat.registerReceiver(this, dismissed,
            new IntentFilter(ACTION_PROGRESS_DISMISSED), androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED);
    }
    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        latestStartId = startId;
        uploadingNow = true;
        // App ka pehle wala "Uploading" notification hatao — sirf ye ek notification rahe.
        UploadNotificationReceiver.clearIfActive(this);
        Notification n = notification("Pixelgram • Uploading (" + STAGING_SHARE + "%)", STAGING_SHARE, false, "Upload: " + STAGING_SHARE + "% " + bar(STAGING_SHARE), "/profile");
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        else startForeground(NOTIFICATION_ID, n);
        guard.removeCallbacks(guardTick);
        guard.postDelayed(guardTick, 700);
        worker.execute(this::drain);
        return START_REDELIVER_INTENT;
    }
    private void drain() {
        if (stopped) return;
        int startId = latestStartId;
        PowerManager pm = (PowerManager)getSystemService(POWER_SERVICE);
        if (pm != null && (wake == null || !wake.isHeld())) {
            wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "pixelgram:media_upload");
            wake.acquire(6 * 60 * 60 * 1000L);
        }
        JSONObject last = null;
        for (JSONObject job : NativeUploadStore.list(this)) {
            if (stopped) return;
            if (!NativeUploadStore.active(job)) continue;
            last = job;
            loadThumb(job);
            lastShownProgress = -1;
            try {
                job.put("status", "uploading"); NativeUploadStore.write(this, job);
                boolean b2 = job.has("b2Key");
                if (b2) b2Transfer(job, "media", job.getString("b2Key"), job.getString("contentType"));
                else transfer(job, "media", job.getString("bucket"), job.getString("path"), job.getString("contentType"));
                if ("reel".equals(job.optString("kind"))) {
                    // Reel ka cover kabhi kaala na ho: kaala/missing ho to video se asli frame.
                    ensureReelCover(job);
                    if (job.optLong("coverSize") <= 0) {
                        job.getJSONObject("row").put("thumbnail_url", JSONObject.NULL);
                        job.getJSONObject("fallback").put("thumbnail_url", JSONObject.NULL);
                    }
                }
                if (job.optLong("coverSize") > 0) {
                    try {
                        if (b2) b2Transfer(job, "cover", job.getString("b2CoverKey"), "image/jpeg");
                        else transfer(job, "cover", job.getString("coverBucket"), job.getString("coverPath"), "image/jpeg");
                    }
                    catch (Exception e) {
                        job.getJSONObject("row").put("thumbnail_url", JSONObject.NULL);
                        job.getJSONObject("fallback").put("thumbnail_url", JSONObject.NULL);
                    }
                }
                progress(job, 99);
                publish(job);
                job.put("status", "complete"); job.put("progress", 100);
                NativeUploadStore.releasePrivateData(this, job);
            } catch (Exception e) {
                if (stopped) return; // Process shutdown leaves durable work resumable.
                try { job.put("status", "error"); job.put("error", e.getMessage() == null ? "Upload fail hua" : e.getMessage());
                    NativeUploadStore.releasePrivateData(this, job); } catch (Exception ignored) {}
            }
        }
        boolean remaining = false;
        for (JSONObject j : NativeUploadStore.list(this)) if (NativeUploadStore.active(j)) remaining = true;
        if (remaining) { worker.execute(this::drain); return; }
        if (wake != null && wake.isHeld()) wake.release();
        // A later enqueue has its own worker; do not stop that newer service start.
        if (latestStartId != startId) return;
        if (last != null) {
            boolean success = "complete".equals(last.optString("status"));
            String url = "video".equals(last.optString("kind")) ? "/videos/" + last.optString("recordId")
                : "reel".equals(last.optString("kind")) ? "/reels?r=" + last.optString("recordId")
                : "post".equals(last.optString("kind")) ? "/post/" + last.optString("recordId") : "/stories";
            synchronized (notifLock) {
                uploadingNow = false;
                // Progress wala hatao, aur ek hi "complete" message screen par pop-up ho.
                stopForeground(STOP_FOREGROUND_REMOVE);
            }
            // Pehle jaisa: app ke purane alerts channel se awaaz ke saath screen par pop-up.
            UploadNotificationReceiver.show(this, 100,
                success ? "Pixelgram • Upload Complete! 🎉" : "Pixelgram • Upload failed",
                success ? last.optString("label") + " successfully share ho gaya! ✅" : last.optString("error"),
                success ? url : "/profile", success ? "complete" : "error");
        } else { synchronized (notifLock) { uploadingNow = false; stopForeground(STOP_FOREGROUND_REMOVE); } }
        stopSelfResult(startId);
    }
    /** Pehle 20% file ki taiyari (app me hi gin li jaati hai); network upload 20% se 99% tak. */
    static final int STAGING_SHARE = 20;
    private void progress(JSONObject job, int value) throws Exception {
        int raw = Math.min(99, Math.max(0, value));
        int p = raw >= 99 ? 99 : STAGING_SHARE + Math.round(raw * (98 - STAGING_SHARE) / 98f);
        long now = SystemClock.uptimeMillis();
        // 1% 2% 3% ... 100 tak count — har badlav par update (Android limit ke liye ~250ms gap).
        if (p == lastShownProgress || (p < 98 && now - lastShownAt < 250)) return;
        lastShownProgress = p; lastShownAt = now;
        job.put("progress", p); NativeUploadStore.write(this, job);
        String label = job.optString("label");
        String title = p >= 99 ? "Pixelgram • Publishing (99%)" : "Pixelgram • Uploading (" + p + "%)";
        String body = p >= 99 ? label + ": share ho raha hai…" : label + ": " + p + "% " + bar(p);
        synchronized (notifLock) {
            if (!uploadingNow) return;
            getSystemService(NotificationManager.class).notify(NOTIFICATION_ID, notification(title, p, false, body, "/profile"));
        }
    }
    private static String bar(int percent) {
        int filled = Math.min(10, Math.max(0, Math.round(percent / 10f)));
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < 10; i++) b.append(i < filled ? '■' : '□');
        return b.toString();
    }
    private void loadThumb(JSONObject job) {
        String id = job.optString("id");
        if (id.equals(thumbJobId)) return;
        thumbJobId = id; thumb = null;
        try {
            File cover = NativeUploadStore.part(this, id, "cover");
            File media = NativeUploadStore.part(this, id, "media");
            Bitmap b = null;
            if (cover.exists() && cover.length() > 0) b = decodeSmall(cover);
            if (b == null && media.exists() && job.optString("contentType").startsWith("image")) b = decodeSmall(media);
            if (b == null && media.exists()) {
                MediaMetadataRetriever r = new MediaMetadataRetriever();
                try {
                    r.setDataSource(media.getAbsolutePath());
                    Bitmap frame = r.getFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                    if (frame != null) {
                        float scale = 256f / Math.max(frame.getWidth(), frame.getHeight());
                        b = scale < 1 ? Bitmap.createScaledBitmap(frame, Math.max(1, Math.round(frame.getWidth() * scale)),
                            Math.max(1, Math.round(frame.getHeight() * scale)), true) : frame;
                    }
                } finally { try { r.release(); } catch (Exception ignored) {} }
            }
            thumb = b;
        } catch (Throwable ignored) { thumb = null; }
    }
    /** Average brightness 0-255 (24x24 sample). */
    private static double luma(Bitmap b) {
        Bitmap s = Bitmap.createScaledBitmap(b, 24, 24, true);
        int[] px = new int[24 * 24];
        s.getPixels(px, 0, 24, 0, 0, 24, 24);
        double sum = 0;
        for (int c : px) sum += ((c >> 16) & 255) * 0.299 + ((c >> 8) & 255) * 0.587 + (c & 255) * 0.114;
        return sum / px.length;
    }
    private static Bitmap scaleTo(Bitmap f, int max) {
        float scale = (float)max / Math.max(f.getWidth(), f.getHeight());
        return scale < 1 ? Bitmap.createScaledBitmap(f, Math.max(1, Math.round(f.getWidth() * scale)),
            Math.max(1, Math.round(f.getHeight() * scale)), true) : f;
    }
    /** Cover kaala (WebView canvas wala black frame) ya missing ho to video file se saaf frame JPEG banao. */
    private void ensureReelCover(JSONObject job) {
        if (job.optBoolean("coverDone")) return;
        try {
            String id = job.getString("id");
            File cover = NativeUploadStore.part(this, id, "cover");
            File media = NativeUploadStore.part(this, id, "media");
            if (cover.exists() && cover.length() > 0 && job.optLong("coverSize") > 0) {
                Bitmap c = decodeSmall(cover);
                if (c != null && luma(c) >= 14) return;
            }
            if (!media.exists()) return;
            Bitmap best = null; double bestL = -1;
            MediaMetadataRetriever r = new MediaMetadataRetriever();
            try {
                r.setDataSource(media.getAbsolutePath());
                long durUs = 0;
                try { durUs = Long.parseLong(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)) * 1000L; } catch (Exception ignored) {}
                long[] times = { 1_000_000L, 500_000L, 2_000_000L, durUs / 4, durUs / 2, 0L };
                for (long t : times) {
                    if (t < 0 || (durUs > 0 && t > durUs)) continue;
                    Bitmap f = r.getFrameAtTime(t, MediaMetadataRetriever.OPTION_CLOSEST_SYNC);
                    if (f == null) continue;
                    Bitmap sc = scaleTo(f, 720);
                    double l = luma(sc);
                    if (l > bestL) { bestL = l; best = sc; }
                    if (l >= 14) break;
                }
            } finally { try { r.release(); } catch (Exception ignored) {} }
            if (best == null) return;
            try (FileOutputStream out = new FileOutputStream(cover, false)) {
                best.compress(Bitmap.CompressFormat.JPEG, 85, out);
            }
            job.put("coverSize", cover.length());
            job.remove("coverB2Upload"); job.remove("coverB2Etags");
            NativeUploadStore.write(this, job);
            thumb = scaleTo(best, 256);
        } catch (Throwable ignored) { }
    }
    private static Bitmap decodeSmall(File f) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(f.getAbsolutePath(), o);
        if (o.outWidth <= 0 || o.outHeight <= 0) return null;
        int sample = 1;
        while (Math.max(o.outWidth, o.outHeight) / (sample * 2) >= 256) sample *= 2;
        BitmapFactory.Options d = new BitmapFactory.Options();
        d.inSampleSize = sample;
        return BitmapFactory.decodeFile(f.getAbsolutePath(), d);
    }
    private static class Reply {
        int code; String body; String location; long offset;
    }
    private Reply http(JSONObject job, String method, String address, byte[] body, String contentType, String[][] extra) throws Exception {
        URL url = new URL(address);
        URL base = new URL(job.getString("base"));
        if (!"https".equals(url.getProtocol()) || !base.getHost().equals(url.getHost())) throw new IOException("Invalid upload host");
        HttpURLConnection c = (HttpURLConnection)url.openConnection();
        c.setInstanceFollowRedirects(false); c.setRequestMethod(method); c.setConnectTimeout(20000); c.setReadTimeout(60000);
        c.setRequestProperty("apikey", job.getString("apikey")); c.setRequestProperty("Authorization", "Bearer " + job.getString("accessToken"));
        c.setRequestProperty("Tus-Resumable", "1.0.0");
        if (extra != null) for (String[] pair : extra) c.setRequestProperty(pair[0], pair[1]);
        try {
            if (body != null) { c.setDoOutput(true); c.setFixedLengthStreamingMode(body.length);
                c.setRequestProperty("Content-Type", contentType); try (OutputStream out = c.getOutputStream()) { out.write(body); } }
            Reply r = new Reply(); r.code = c.getResponseCode(); r.location = c.getHeaderField("Location");
            String offset = c.getHeaderField("Upload-Offset"); r.offset = offset == null ? 0 : Long.parseLong(offset);
            InputStream stream = r.code >= 400 ? c.getErrorStream() : c.getInputStream();
            ByteArrayOutputStream text = new ByteArrayOutputStream();
            if (stream != null) try (InputStream in = stream) { byte[] b = new byte[8192]; int count;
                while ((count = in.read(b)) != -1 && text.size() < 65536) text.write(b, 0, count); }
            r.body = new String(text.toByteArray(), StandardCharsets.UTF_8);
            return r;
        } finally { c.disconnect(); }
    }
    private Reply request(JSONObject job, String method, String address, byte[] body, String type, String[][] headers) throws Exception {
        Reply r = http(job, method, address, body, type, headers);
        if (r.code == 401) {
            byte[] tokenBody = new JSONObject().put("refresh_token", job.getString("refreshToken")).toString().getBytes(StandardCharsets.UTF_8);
            Reply token = http(job, "POST", job.getString("base") + "/auth/v1/token?grant_type=refresh_token", tokenBody, "application/json", null);
            if (token.code != 200) throw new IOException("Login expire ho gaya — dobara login karke upload karein");
            JSONObject refreshed = new JSONObject(token.body);
            job.put("accessToken", refreshed.getString("access_token")); job.put("refreshToken", refreshed.getString("refresh_token"));
            NativeUploadStore.write(this, job);
            r = http(job, method, address, body, type, headers);
        }
        return r;
    }
    private static String meta(String key, String value) {
        return key + " " + Base64.encodeToString(value.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP);
    }
    private void transfer(JSONObject job, String part, String bucket, String path, String type) throws Exception {
        if (job.optBoolean(part + "Done")) return;
        File file = NativeUploadStore.part(this, job.getString("id"), part);
        String endpoint = job.getString("base") + "/storage/v1/upload/resumable";
        String key = part + "Url";
        int failures = 0;
        while (!stopped) {
            try {
                String uploadUrl = job.optString(key);
                if (uploadUrl.isEmpty()) {
                    Reply create = request(job, "POST", endpoint, new byte[0], "application/offset+octet-stream", new String[][]{
                        {"Upload-Length", String.valueOf(file.length())}, {"x-upsert", "true"},
                        {"Upload-Metadata", meta("bucketName", bucket) + "," + meta("objectName", path) + "," + meta("contentType", type) + "," + meta("cacheControl", "31536000")} });
                    if (create.code != 201 || create.location == null) throw new IOException("Storage [" + create.code + "]: " + create.body);
                    uploadUrl = new URL(new URL(endpoint + "/"), create.location).toString();
                    job.put(key, uploadUrl); NativeUploadStore.write(this, job);
                }
                Reply head = request(job, "HEAD", uploadUrl, null, null, null);
                if (head.code == 404 || head.code == 410) { job.remove(key); NativeUploadStore.write(this, job); throw new IOException("Expired upload; retrying"); }
                if (head.code != 200 && head.code != 204) throw new IOException("Storage [" + head.code + "]: " + head.body);
                long offset = head.offset;
                if (offset < 0 || offset > file.length()) throw new IOException("Invalid upload offset");
                try (RandomAccessFile in = new RandomAccessFile(file, "r")) {
                    while (offset < file.length() && !stopped) {
                        int size = (int)Math.min(6 * 1024 * 1024, file.length() - offset);
                        byte[] bytes = new byte[size]; in.seek(offset); in.readFully(bytes);
                        Reply patch = request(job, "PATCH", uploadUrl, bytes, "application/offset+octet-stream", new String[][]{{"Upload-Offset", String.valueOf(offset)}});
                        if (patch.code != 204 || patch.offset != offset + size) throw new IOException("Storage [" + patch.code + "]: " + patch.body);
                        offset = patch.offset; failures = 0;
                        if ("media".equals(part)) progress(job, (int)Math.min(98, offset * 98 / Math.max(1, file.length())));
                    }
                }
                if (stopped) throw new InterruptedException();
                job.put(part + "Done", true); NativeUploadStore.write(this, job); return;
            } catch (Exception e) {
                if (stopped || ++failures > 5) throw e;
                Thread.sleep(Math.min(10000, failures * 2000L)); // HEAD obtains server offset; never guess received bytes.
            }
        }
        throw new InterruptedException();
    }
    private static final long B2_PART = 8L * 1024 * 1024;
    /** Backblaze B2 multipart upload: finished parts are remembered, so a restart continues from the next part. */
    private void b2Transfer(JSONObject job, String part, String key, String type) throws Exception {
        if (job.optBoolean(part + "Done")) return;
        File file = NativeUploadStore.part(this, job.getString("id"), part);
        String fn = job.getString("base") + "/functions/v1/b2-media";
        long length = file.length();
        int total = (int)Math.max(1, (length + B2_PART - 1) / B2_PART);
        int failures = 0;
        while (!stopped) {
            try {
                String uploadId = job.optString(part + "B2Upload");
                if (uploadId.isEmpty()) {
                    Reply r = request(job, "POST", fn, new JSONObject().put("action", "create").put("key", key).put("contentType", type)
                        .toString().getBytes(StandardCharsets.UTF_8), "application/json", null);
                    if (r.code != 200) throw new IOException("Storage [" + r.code + "]: " + r.body);
                    uploadId = new JSONObject(r.body).getString("uploadId");
                    job.put(part + "B2Upload", uploadId); job.put(part + "B2Etags", new JSONObject()); NativeUploadStore.write(this, job);
                }
                JSONObject etags = job.optJSONObject(part + "B2Etags");
                if (etags == null) { etags = new JSONObject(); job.put(part + "B2Etags", etags); }
                try (RandomAccessFile in = new RandomAccessFile(file, "r")) {
                    for (int start = 1; start <= total && !stopped; start += 10) {
                        JSONArray need = new JSONArray();
                        for (int n = start; n <= Math.min(total, start + 9); n++) if (!etags.has(String.valueOf(n))) need.put(n);
                        if (need.length() == 0) continue;
                        Reply s = request(job, "POST", fn, new JSONObject().put("action", "sign").put("key", key).put("uploadId", uploadId)
                            .put("parts", need).toString().getBytes(StandardCharsets.UTF_8), "application/json", null);
                        if (s.code != 200) throw new IOException("Storage [" + s.code + "]: " + s.body);
                        JSONObject urls = new JSONObject(s.body).getJSONObject("urls");
                        for (int i = 0; i < need.length() && !stopped; i++) {
                            int n = need.getInt(i);
                            long offset = (n - 1) * B2_PART;
                            int size = (int)Math.max(0, Math.min(B2_PART, length - offset));
                            byte[] bytes = new byte[size]; in.seek(offset); in.readFully(bytes);
                            long doneBefore = 0;
                            for (int k = 1; k <= total; k++) if (etags.has(String.valueOf(k)))
                                doneBefore += Math.max(0, Math.min(B2_PART, length - (k - 1) * B2_PART));
                            etags.put(String.valueOf(n), putB2Part(urls.getString(String.valueOf(n)), bytes,
                                "media".equals(part) ? job : null, doneBefore, length));
                            NativeUploadStore.write(this, job); failures = 0;
                            if ("media".equals(part)) progress(job, (int)Math.min(98, Math.min(length, doneBefore + bytes.length) * 98 / Math.max(1, length)));
                        }
                    }
                }
                if (stopped) throw new InterruptedException();
                JSONArray parts = new JSONArray();
                for (int n = 1; n <= total; n++) parts.put(new JSONObject().put("n", n).put("etag", etags.getString(String.valueOf(n))));
                Reply c = request(job, "POST", fn, new JSONObject().put("action", "complete").put("key", key).put("uploadId", uploadId)
                    .put("parts", parts).toString().getBytes(StandardCharsets.UTF_8), "application/json", null);
                if (c.code != 200) {
                    if (c.body != null && (c.body.contains("NoSuchUpload") || c.body.contains("InvalidPart"))) {
                        job.remove(part + "B2Upload"); job.remove(part + "B2Etags"); NativeUploadStore.write(this, job);
                    }
                    throw new IOException("Storage [" + c.code + "]: " + c.body);
                }
                job.put(part + "Done", true); NativeUploadStore.write(this, job); return;
            } catch (Exception e) {
                if (stopped || ++failures > 5) throw e;
                Thread.sleep(Math.min(10000, failures * 2000L));
            }
        }
        throw new InterruptedException();
    }
    private String putB2Part(String address, byte[] bytes, JSONObject job, long doneBefore, long length) throws Exception {
        URL url = new URL(address);
        if (!"https".equals(url.getProtocol()) || !url.getHost().endsWith(".backblazeb2.com")) throw new IOException("Invalid upload host");
        HttpURLConnection c = (HttpURLConnection)url.openConnection();
        c.setInstanceFollowRedirects(false); c.setRequestMethod("PUT"); c.setConnectTimeout(20000); c.setReadTimeout(120000);
        c.setDoOutput(true); c.setFixedLengthStreamingMode(bytes.length);
        try {
            try (OutputStream out = c.getOutputStream()) {
                // Chhote tukdon me bhejo taki 1% se 98% tak har percent dikhe.
                int step = 64 * 1024;
                for (int off = 0; off < bytes.length; off += step) {
                    out.write(bytes, off, Math.min(step, bytes.length - off));
                    if (job != null) progress(job, (int)Math.min(98, (doneBefore + off + Math.min(step, bytes.length - off)) * 98 / Math.max(1, length)));
                }
            }
            int code = c.getResponseCode();
            String etag = c.getHeaderField("ETag");
            if (code != 200 || etag == null) {
                InputStream err = c.getErrorStream(); String body = "";
                if (err != null) try (InputStream e = err) { byte[] b = new byte[2048]; int n = e.read(b); if (n > 0) body = new String(b, 0, n, StandardCharsets.UTF_8); }
                throw new IOException("Storage [" + code + "]: " + body);
            }
            return etag.replace("\"", "");
        } finally { c.disconnect(); }
    }
    private void publish(JSONObject job) throws Exception {
        String endpoint = job.getString("base") + "/rest/v1/" + job.getString("table");
        String query = "?id=eq." + job.getString("recordId") + "&select=id";
        JSONObject row = job.getJSONObject("row");
        for (int attempt = 0; attempt < 6 && !stopped; attempt++) {
            try {
                // Stable UUID makes an interrupted publish retry read back, never create a second item.
                Reply existing = request(job, "GET", endpoint + query, null, null, null);
                if (existing.code != 200) throw new IOException("Publish [" + existing.code + "]: " + existing.body);
                if (new JSONArray(existing.body).length() > 0) return;
                Reply result = request(job, "POST", endpoint + "?select=id", row.toString().getBytes(StandardCharsets.UTF_8), "application/json",
                    new String[][]{{"Prefer", "return=representation"}});
                if (result.code == 201) {
                    JSONArray rows = new JSONArray(result.body);
                    if (rows.length() == 0 || !job.getString("recordId").equals(rows.getJSONObject(0).optString("id"))) throw new IOException("Publish not confirmed");
                    return;
                }
                if (job.optBoolean("hasMusic") && result.code == 400 && (result.body.contains("PGRST204") || result.body.contains("42703"))) {
                    row = job.getJSONObject("fallback"); continue;
                }
                throw new IOException("Publish [" + result.code + "]: " + result.body);
            } catch (Exception e) { if (attempt == 5 || stopped) throw e; Thread.sleep(Math.min(10000, 2000L * (attempt + 1))); }
        }
        throw new InterruptedException();
    }
    // Android 15 data-sync limit: stop promptly, leave work durable for an explicit app return.
    public void onTimeout(int startId, int fgsType) { stopped = true; synchronized (notifLock) { uploadingNow = false; } guard.removeCallbacksAndMessages(null); worker.shutdownNow(); stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); }
    @Override public void onDestroy() {
        running = false; stopped = true;
        synchronized (notifLock) { uploadingNow = false; }
        guard.removeCallbacksAndMessages(null);
        try { unregisterReceiver(dismissed); } catch (Exception ignored) {}
        worker.shutdownNow(); if (wake != null && wake.isHeld()) wake.release(); super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
