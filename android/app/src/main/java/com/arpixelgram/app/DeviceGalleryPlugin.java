package com.arpixelgram.app;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.ContentUris;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Size;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Reel/Story camera ke liye in-app gallery: phone ki photos + videos (newest first)
 * aur unke chhote thumbnails, taaki gallery turant aur app ke style me khule.
 */
@CapacitorPlugin(
    name = "DeviceGallery",
    permissions = {
        @Permission(alias = "media", strings = { Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO }),
        @Permission(alias = "storage", strings = { Manifest.permission.READ_EXTERNAL_STORAGE })
    }
)
public class DeviceGalleryPlugin extends Plugin {
    private final ExecutorService thumbPool = Executors.newFixedThreadPool(4);
    private final ExecutorService listPool = Executors.newSingleThreadExecutor();

    private String alias() {
        return Build.VERSION.SDK_INT >= 33 ? "media" : "storage";
    }

    @PluginMethod
    public void hasAccess(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", getPermissionState(alias()) == PermissionState.GRANTED);
        call.resolve(result);
    }

    @PluginMethod
    public void listMedia(PluginCall call) {
        if (getPermissionState(alias()) != PermissionState.GRANTED) {
            requestPermissionForAlias(alias(), call, "onMediaPermission");
            return;
        }
        queryMedia(call);
    }

    @PermissionCallback
    private void onMediaPermission(PluginCall call) {
        if (getPermissionState(alias()) == PermissionState.GRANTED) {
            queryMedia(call);
        } else {
            call.reject("Gallery dikhane ke liye Photos/Videos permission do", "PERMISSION_DENIED");
        }
    }

    private void queryMedia(PluginCall call) {
        final int limit = Math.max(1, Math.min(2000, call.getInt("limit", 600)));
        final String type = call.getString("type", "all");
        listPool.execute(() -> {
            JSArray items = new JSArray();
            Uri collection = MediaStore.Files.getContentUri("external");
            String[] projection = {
                MediaStore.Files.FileColumns._ID,
                MediaStore.Files.FileColumns.MEDIA_TYPE,
                MediaStore.Files.FileColumns.MIME_TYPE,
                MediaStore.Files.FileColumns.DISPLAY_NAME,
                MediaStore.Files.FileColumns.SIZE,
                MediaStore.Files.FileColumns.DATE_ADDED
            };
            if (Build.VERSION.SDK_INT >= 29) {
                String[] withDuration = java.util.Arrays.copyOf(projection, projection.length + 1);
                withDuration[projection.length] = "duration";
                projection = withDuration;
            }
            String image = MediaStore.Files.FileColumns.MEDIA_TYPE + "=" + MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE;
            String video = MediaStore.Files.FileColumns.MEDIA_TYPE + "=" + MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO;
            String selection = "video".equals(type) ? video : "image".equals(type) ? image : "(" + image + " OR " + video + ")";
            String order = MediaStore.Files.FileColumns.DATE_ADDED + " DESC";
            try (Cursor cursor = getContext().getContentResolver().query(collection, projection, selection, null, order)) {
                if (cursor != null) {
                    int idCol = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns._ID);
                    int typeCol = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns.MEDIA_TYPE);
                    int mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns.MIME_TYPE);
                    int nameCol = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns.DISPLAY_NAME);
                    int sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Files.FileColumns.SIZE);
                    int durCol = cursor.getColumnIndex("duration");
                    int count = 0;
                    while (cursor.moveToNext() && count < limit) {
                        long id = cursor.getLong(idCol);
                        boolean isVideo = cursor.getInt(typeCol) == MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO;
                        Uri base = isVideo ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                        JSObject item = new JSObject();
                        item.put("id", String.valueOf(id));
                        item.put("uri", ContentUris.withAppendedId(base, id).toString());
                        item.put("type", isVideo ? "video" : "image");
                        item.put("mimeType", cursor.getString(mimeCol));
                        item.put("fileName", cursor.getString(nameCol));
                        item.put("size", cursor.getLong(sizeCol));
                        item.put("durationMs", durCol >= 0 && isVideo ? cursor.getLong(durCol) : 0);
                        items.put(item);
                        count++;
                    }
                }
                JSObject result = new JSObject();
                result.put("items", items);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Gallery load nahi hui: " + error.getMessage());
            }
        });
    }

    @PluginMethod
    public void thumbnail(PluginCall call) {
        final String uri = call.getString("uri");
        final boolean isVideo = Boolean.TRUE.equals(call.getBoolean("video", false));
        final int size = Math.max(96, Math.min(512, call.getInt("size", 256)));
        if (uri == null || !uri.startsWith("content://")) {
            call.reject("Galat file");
            return;
        }
        thumbPool.execute(() -> {
            Bitmap bitmap = null;
            try {
                ContentResolver resolver = getContext().getContentResolver();
                Uri parsed = Uri.parse(uri);
                if (Build.VERSION.SDK_INT >= 29) {
                    bitmap = resolver.loadThumbnail(parsed, new Size(size, size), null);
                } else {
                    long id = ContentUris.parseId(parsed);
                    bitmap = isVideo
                        ? MediaStore.Video.Thumbnails.getThumbnail(resolver, id, MediaStore.Video.Thumbnails.MINI_KIND, null)
                        : MediaStore.Images.Thumbnails.getThumbnail(resolver, id, MediaStore.Images.Thumbnails.MINI_KIND, null);
                }
                if (bitmap == null) throw new Exception("No thumbnail");
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                bitmap.compress(Bitmap.CompressFormat.JPEG, 72, out);
                JSObject result = new JSObject();
                result.put("data", "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Thumbnail nahi bana: " + error.getMessage());
            } finally {
                if (bitmap != null) bitmap.recycle();
            }
        });
    }

    /** Pixelgram AI ki banayi/edit photo ko phone ki gallery (Pictures/Pixelgram) me save karo. */
    @PluginMethod
    public void saveImage(PluginCall call) {
        final String data = call.getString("data");
        final String baseName = call.getString("fileName", "pixelgram_ai_" + System.currentTimeMillis());
        if (data == null || data.isEmpty()) {
            call.reject("Photo nahi mili");
            return;
        }
        listPool.execute(() -> {
            try {
                String mime = "image/png";
                String b64 = data;
                int comma = data.indexOf(',');
                if (data.startsWith("data:") && comma > 0) {
                    String head = data.substring(5, comma);
                    int semi = head.indexOf(';');
                    mime = semi > 0 ? head.substring(0, semi) : head;
                    b64 = data.substring(comma + 1);
                }
                byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
                String ext = mime.contains("jp") ? ".jpg" : mime.contains("webp") ? ".webp" : ".png";
                ContentResolver resolver = getContext().getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.Images.Media.DISPLAY_NAME, baseName + ext);
                values.put(MediaStore.Images.Media.MIME_TYPE, mime);
                if (Build.VERSION.SDK_INT >= 29) {
                    values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Pixelgram");
                    values.put(MediaStore.Images.Media.IS_PENDING, 1);
                }
                Uri uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new Exception("Gallery me jagah nahi mili");
                try (OutputStream out = resolver.openOutputStream(uri)) {
                    if (out == null) throw new Exception("File nahi khuli");
                    out.write(bytes);
                }
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues done = new ContentValues();
                    done.put(MediaStore.Images.Media.IS_PENDING, 0);
                    resolver.update(uri, done, null, null);
                }
                JSObject result = new JSObject();
                result.put("uri", uri.toString());
                call.resolve(result);
            } catch (Exception error) {
                call.reject("Photo save nahi hui: " + error.getMessage());
            }
        });
    }
}
