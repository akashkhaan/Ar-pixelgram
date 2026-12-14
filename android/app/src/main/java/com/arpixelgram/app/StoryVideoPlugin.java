package com.arpixelgram.app;

import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.effect.Presentation;
import androidx.media3.transformer.Composition;
import androidx.media3.transformer.DefaultEncoderFactory;
import androidx.media3.transformer.EditedMediaItem;
import androidx.media3.transformer.Effects;
import androidx.media3.transformer.ExportException;
import androidx.media3.transformer.ExportResult;
import androidx.media3.transformer.ProgressHolder;
import androidx.media3.transformer.Transformer;
import androidx.media3.transformer.VideoEncoderSettings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.collect.ImmutableList;
import java.io.File;
import java.io.FileOutputStream;
import java.util.Collections;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Story video ko WhatsApp jaisa chhota banata hai: H.264, 720p, ~2.5 Mbps.
 * Isse koi bhi phone turant play kar leta hai (HEVC / 4K / bhari file ka black screen nahi).
 * Kuch bhi fail ho to JS original file hi upload karta hai.
 */
@CapacitorPlugin(name = "StoryVideo")
public class StoryVideoPlugin extends Plugin {
    private static final int TARGET_SHORT_SIDE = 720;
    private static final int TARGET_BITRATE = 2_500_000;
    private static final long TIMEOUT_MS = 15 * 60_000L;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());

    private File dir() {
        File d = new File(getContext().getCacheDir(), "story_video");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    private File input(String id) {
        if (id == null || !id.matches("[a-f0-9-]{36}")) throw new IllegalArgumentException("Invalid id");
        return new File(dir(), id + ".in");
    }

    @PluginMethod
    public void begin(PluginCall call) {
        io.execute(() -> {
            try {
                // purani bachi files saaf
                File[] old = dir().listFiles();
                if (old != null) for (File f : old) if (System.currentTimeMillis() - f.lastModified() > 6 * 3600_000L) f.delete();
                String id = UUID.randomUUID().toString();
                input(id).delete();
                JSObject r = new JSObject();
                r.put("id", id);
                call.resolve(r);
            } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
        });
    }

    @PluginMethod
    public void appendChunk(PluginCall call) {
        io.execute(() -> {
            try {
                byte[] bytes = Base64.decode(call.getString("data", ""), Base64.NO_WRAP);
                if (bytes.length > 4 * 1024 * 1024) throw new IllegalArgumentException("Chunk too large");
                try (FileOutputStream out = new FileOutputStream(input(call.getString("id")), true)) { out.write(bytes); }
                call.resolve();
            } catch (Exception e) { call.reject(String.valueOf(e.getMessage())); }
        });
    }

    @PluginMethod
    public void cleanup(PluginCall call) {
        io.execute(() -> {
            try {
                String id = call.getString("id");
                input(id).delete();
                new File(dir(), id + ".mp4").delete();
            } catch (Exception ignored) {}
            call.resolve();
        });
    }

    @PluginMethod
    public void compress(PluginCall call) {
        final String id = call.getString("id");
        final File in;
        try { in = input(id); } catch (Exception e) { call.reject("Invalid id"); return; }
        if (!in.exists() || in.length() == 0) { call.reject("No input"); return; }
        final File out = new File(dir(), id + ".mp4");
        out.delete();

        int[] size;
        String videoMime;
        long bitrate;
        try {
            size = displaySize(in);
            videoMime = videoMime(in);
            bitrate = bitrate(in);
        } catch (Exception e) { call.reject("Unreadable video"); return; }

        int shortSide = Math.min(size[0], size[1]);
        boolean alreadyLight = MimeTypes.VIDEO_H264.equals(videoMime) && shortSide <= TARGET_SHORT_SIDE + 8
            && bitrate > 0 && bitrate <= 3_500_000;
        if (alreadyLight) {
            JSObject r = new JSObject();
            r.put("skipped", true);
            call.resolve(r);
            return;
        }

        int w = size[0], h = size[1];
        if (shortSide > TARGET_SHORT_SIDE) {
            float scale = TARGET_SHORT_SIDE / (float) shortSide;
            w = Math.round(w * scale);
            h = Math.round(h * scale);
        }
        w -= w % 2; h -= h % 2;
        final int outW = Math.max(2, w), outH = Math.max(2, h);
        final AtomicBoolean finished = new AtomicBoolean(false);

        main.post(() -> {
            final Transformer[] holder = new Transformer[1];
            final ProgressHolder progress = new ProgressHolder();
            final Runnable[] poll = new Runnable[1];
            final Runnable timeout = () -> {
                if (finished.compareAndSet(false, true)) {
                    try { if (holder[0] != null) holder[0].cancel(); } catch (Throwable ignored) {}
                    main.removeCallbacks(poll[0]);
                    out.delete();
                    call.reject("Timeout");
                }
            };
            poll[0] = () -> {
                if (finished.get() || holder[0] == null) return;
                try {
                    if (holder[0].getProgress(progress) == Transformer.PROGRESS_STATE_AVAILABLE) {
                        JSObject p = new JSObject();
                        p.put("id", id);
                        p.put("progress", progress.progress);
                        notifyListeners("progress", p);
                    }
                } catch (Throwable ignored) {}
                main.postDelayed(poll[0], 400);
            };
            try {
                EditedMediaItem item = new EditedMediaItem.Builder(MediaItem.fromUri(Uri.fromFile(in)))
                    .setEffects(new Effects(Collections.emptyList(), ImmutableList.of(
                        Presentation.createForWidthAndHeight(outW, outH, Presentation.LAYOUT_SCALE_TO_FIT))))
                    .build();
                DefaultEncoderFactory encoders = new DefaultEncoderFactory.Builder(getContext())
                    .setRequestedVideoEncoderSettings(new VideoEncoderSettings.Builder().setBitrate(TARGET_BITRATE).build())
                    .setEnableFallback(true)
                    .build();
                Transformer transformer = new Transformer.Builder(getContext())
                    .setVideoMimeType(MimeTypes.VIDEO_H264)
                    .setAudioMimeType(MimeTypes.AUDIO_AAC)
                    .setEncoderFactory(encoders)
                    .addListener(new Transformer.Listener() {
                        @Override
                        public void onCompleted(Composition composition, ExportResult result) {
                            main.removeCallbacks(timeout);
                            main.removeCallbacks(poll[0]);
                            if (!finished.compareAndSet(false, true)) return;
                            if (out.exists() && out.length() > 1000) {
                                in.delete();
                                JSObject r = new JSObject();
                                r.put("path", out.getAbsolutePath());
                                r.put("size", out.length());
                                call.resolve(r);
                            } else {
                                out.delete();
                                call.reject("Empty output");
                            }
                        }

                        @Override
                        public void onError(Composition composition, ExportResult result, ExportException e) {
                            main.removeCallbacks(timeout);
                            main.removeCallbacks(poll[0]);
                            if (!finished.compareAndSet(false, true)) return;
                            out.delete();
                            call.reject(String.valueOf(e.getMessage()));
                        }
                    })
                    .build();
                holder[0] = transformer;
                main.postDelayed(timeout, TIMEOUT_MS);
                transformer.start(item, out.getAbsolutePath());
                main.postDelayed(poll[0], 400);
            } catch (Throwable t) {
                main.removeCallbacks(timeout);
                if (finished.compareAndSet(false, true)) {
                    out.delete();
                    call.reject(String.valueOf(t.getMessage()));
                }
            }
        });
    }

    private static int[] displaySize(File f) throws Exception {
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(f.getAbsolutePath());
            int w = parse(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH));
            int h = parse(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT));
            int rot = parse(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION));
            if (w <= 0 || h <= 0) throw new IllegalStateException("No video size");
            return (rot == 90 || rot == 270) ? new int[]{h, w} : new int[]{w, h};
        } finally { try { r.release(); } catch (Exception ignored) {} }
    }

    private static long bitrate(File f) {
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
            r.setDataSource(f.getAbsolutePath());
            String b = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE);
            return b == null ? 0 : Long.parseLong(b.trim());
        } catch (Exception e) { return 0; }
        finally { try { r.release(); } catch (Exception ignored) {} }
    }

    private static String videoMime(File f) {
        MediaExtractor x = new MediaExtractor();
        try {
            x.setDataSource(f.getAbsolutePath());
            for (int i = 0; i < x.getTrackCount(); i++) {
                String m = x.getTrackFormat(i).getString(MediaFormat.KEY_MIME);
                if (m != null && m.startsWith("video/")) return m;
            }
        } catch (Exception ignored) {
        } finally { x.release(); }
        return "";
    }

    private static int parse(String s) {
        try { return s == null ? 0 : Integer.parseInt(s.trim()); } catch (Exception e) { return 0; }
    }
}
