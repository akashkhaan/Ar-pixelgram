package com.arpixelgram.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.PictureInPictureParams;
import android.app.RemoteAction;
import android.graphics.drawable.Icon;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.util.Rational;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

public class MainActivity extends BridgeActivity {
    private static final int PERMISSION_REQUEST_CODE = 9001;
    public static final String CHANNEL_ALERTS = "ar_pixelgram_alerts_v2";
    public static final String CHANNEL_CALLS = "ar_pixelgram_calls_v2";
    public static final String CHANNEL_UPLOADS = "ar_pixelgram_uploads_v2";
    /** Single notification id for a call, shared with ArFirebaseMessagingService. */
    public static final int CALL_NOTIF_ID = 4321;

    private static final AtomicInteger notifIdSeq = new AtomicInteger(100);
    private PowerManager.WakeLock wakeLock;
    public static volatile boolean isCallActive = false;
    public static volatile boolean isWebReady = false;
    private static volatile MainActivity instance;

    /** Latest FCM token, queued until the WebView is ready to store it. */
    private static volatile String pendingFcmToken;
    private static volatile String pendingNotificationAction;

    /** Hands a Firebase registration token to the web layer so it can be saved. */
    public static void deliverFcmTokenToWeb(String token) {
        if (token == null || token.isEmpty()) return;
        pendingFcmToken = token;
        final MainActivity activity = instance;
        if (activity == null) return;
        activity.runOnUiThread(() -> activity.flushPendingWebEvents());
    }

    private void flushPendingWebEvents() {
        try {
            WebView webView = getBridge().getWebView();
        webView.setBackgroundColor(android.graphics.Color.parseColor("#0B0B0F"));
            if (webView == null) return;
            String token = pendingFcmToken;
            if (token != null) {
                pendingFcmToken = null;
                webView.evaluateJavascript(
                    "window.__arFcmToken=" + jsString(token)
                        + ";window.dispatchEvent(new CustomEvent('appFcmToken',{detail:{token:"
                        + jsString(token) + "}}));",
                    null
                );
            }
            String action = pendingNotificationAction;
            if (action != null) {
                pendingNotificationAction = null;
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('appNotificationAction',{detail:" + action + "}));",
                    null
                );
            }
        } catch (Exception ignored) {}
    }

    private static String jsString(String value) {
        if (value == null) return "\"\"";
        return "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"")
            .replace("\n", " ").replace("\r", " ") + "\"";
    }

    /** Fetches the Firebase token (no-op when google-services.json is absent). */
    private void initFirebaseMessaging() {
        try {
            String cached = getSharedPreferences("ar_pixelgram_push", MODE_PRIVATE)
                .getString("fcm_token", null);
            if (cached != null) pendingFcmToken = cached;

            com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken()
                .addOnCompleteListener(task -> {
                    if (task.isSuccessful() && task.getResult() != null) {
                        getSharedPreferences("ar_pixelgram_push", MODE_PRIVATE)
                            .edit().putString("fcm_token", task.getResult()).apply();
                        deliverFcmTokenToWeb(task.getResult());
                    }
                });
        } catch (Throwable t) {
            // Firebase not configured in this build — push stays off, app works.
            android.util.Log.w("ArPixelgram", "Firebase messaging unavailable: " + t.getMessage());
        }
    }

    /** Turns a notification tap / Answer / Decline into a web event. */
    static volatile String lastNotificationAction = null;
    /** Call "Answer"/"Join" se app khula: logo animation skip karne ke liye. */
    static volatile long callLaunchAt = 0L;

    private void handleNotificationIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getStringExtra("callAction");
        String url = intent.getStringExtra("notifUrl");
        if (action == null && url == null) return;
        pendingNotificationAction = "{"
            + "\"action\":" + jsString(action != null ? action : "open") + ","
            + "\"url\":" + jsString(url != null ? url : "/") + ","
            + "\"kind\":" + jsString(intent.getStringExtra("callKind")) + ","
            + "\"peerId\":" + jsString(intent.getStringExtra("peerId")) + ","
            + "\"groupId\":" + jsString(intent.getStringExtra("groupId")) + ","
            + "\"callId\":" + jsString(intent.getStringExtra("callId")) + ","
            + "\"callerName\":" + jsString(intent.getStringExtra("callerName")) + ","
            + "\"callerAvatar\":" + jsString(intent.getStringExtra("callerAvatar")) + ","
            + "\"ts\":" + System.currentTimeMillis()
            + "}";
        lastNotificationAction = pendingNotificationAction;
        if ("answer".equals(action) || "join".equals(action)) callLaunchAt = System.currentTimeMillis();
        boolean ringingOpen = (action == null || "open".equals(action)) && intent.getStringExtra("callId") != null;
        if (!ringingOpen) try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(4321);
        } catch (Exception ignored) {}
        runOnUiThread(this::flushPendingWebEvents);
    }

    /**
     * pixelgram.cv ka link (WhatsApp / Facebook / Instagram se) app me khula:
     * notification tap jaisa hi "open" event bhejte hain, web wahi page khol deta hai.
     */
    private void handleLinkIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
        Uri data = intent.getData();
        if (data == null || !"pixelgram.cv".equalsIgnoreCase(data.getHost())) return;
        String path = data.getEncodedPath();
        if (path == null || !path.startsWith("/")) return;
        String query = data.getEncodedQuery();
        String url = query != null && !query.isEmpty() ? path + "?" + query : path;
        pendingNotificationAction = "{"
            + "\"action\":\"open\","
            + "\"url\":" + jsString(url) + ","
            + "\"ts\":" + System.currentTimeMillis()
            + "}";
        lastNotificationAction = pendingNotificationAction;
        runOnUiThread(this::flushPendingWebEvents);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleNotificationIntent(intent);
        handleLinkIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        KeepAliveService.start(this);
        forceDarkNavBar();
        flushPendingWebEvents();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) forceDarkNavBar();
        if (hasFocus && launchNavHidden) applyLaunchNavHidden(true);
    }

    /** App khulte waqt (launch animation) neeche ki navigation bar patti chhupi rahe; launch khatam hote hi wapas. */
    private volatile boolean launchNavHidden = false;
    private static final int LAUNCH_NAV_FLAGS = android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE
        | android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        | android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
        | android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;

    private void applyLaunchNavHidden(boolean hide) {
        try {
            android.view.View dv = getWindow().getDecorView();
            int flags = dv.getSystemUiVisibility();
            dv.setSystemUiVisibility(hide ? (flags | LAUNCH_NAV_FLAGS) : (flags & ~LAUNCH_NAV_FLAGS));
        } catch (Exception ignored) {}
    }

    private void endLaunchNavHidden() {
        if (!launchNavHidden) return;
        launchNavHidden = false;
        applyLaunchNavHidden(false);
        forceDarkNavBar();
    }

    /** Navigation bar ko dark (#0B0B0F) aur light-icons-off rakho; splash ke baad system/theme reset kare to bhi. */
    private void forceDarkNavBar() {
        try {
            final android.view.Window win = getWindow();
            final int dark = Color.parseColor("#0B0B0F");
            win.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
            win.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            win.setNavigationBarColor(dark);
            if (Build.VERSION.SDK_INT >= 28) win.setNavigationBarDividerColor(dark);
            if (Build.VERSION.SDK_INT >= 29) win.setNavigationBarContrastEnforced(false);
            android.view.View dv = win.getDecorView();
            if (Build.VERSION.SDK_INT >= 26) {
                dv.setSystemUiVisibility(dv.getSystemUiVisibility() & ~android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
            }
            new androidx.core.view.WindowInsetsControllerCompat(win, dv).setAppearanceLightNavigationBars(false);
        } catch (Exception ignored) {}
    }

    /** Called when the user taps "End call" on the ongoing-call notification. */
    public static void requestHangupFromNotification() {
        final MainActivity activity = instance;
        if (activity == null) return;
        activity.runOnUiThread(() -> {
            try {
                activity.getBridge().getWebView().evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('appEndCallRequested'));",
                    null
                );
            } catch (Exception ignored) {}
        });
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        androidx.core.splashscreen.SplashScreen splashScreen = androidx.core.splashscreen.SplashScreen.installSplashScreen(this);
        registerPlugin(BackgroundUploadPlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(DeviceMusicPlugin.class);
        registerPlugin(DeviceGalleryPlugin.class);
        registerPlugin(QuietMicPlugin.class);
        registerPlugin(WakeWordPlugin.class);
        registerPlugin(ScreenAwakePlugin.class);
        registerPlugin(StoryVideoPlugin.class);
        registerPlugin(BackgroundPushPlugin.class);
        isWebReady = false;
        super.onCreate(savedInstanceState);
        final long appBootTime = System.currentTimeMillis();
        // Release as soon as the resolved route paints; timeout is only crash recovery.
        splashScreen.setKeepOnScreenCondition(() -> !isWebReady && (System.currentTimeMillis() - appBootTime < 8000));
        // Neeche ki navigation bar hamesha dark rahe (launch ke time white patti na dikhe)
        forceDarkNavBar();
        // Launch animation ke dauraan neeche ki white patti na dikhe: nav bar chhupao (max 12s safety)
        launchNavHidden = true;
        applyLaunchNavHidden(true);
        new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(this::endLaunchNavHidden, 12000);
        try {
            getWindow().getDecorView().setBackgroundColor(Color.parseColor("#0B0B0F"));
        } catch (Exception ignored) {}
        instance = this;
        // User ne app khud khola: "Pixelgram active" dobara dikh sakti hai.
        KeepAliveService.start(this, true);
        createNotificationChannels();
        // App band ho tab bhi naya update aate hi notification aaye
        UpdateCheckWorker.schedule(this);

        WebView webView = getBridge().getWebView();
        WebSettings settings = webView.getSettings();
        webView.setBackgroundColor(Color.parseColor("#0B0B0F"));
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        // Phone dark mode WebView ko auto-dark na kare (white screens white hi rahen; app apna dark theme CSS se chalata hai)
        if (Build.VERSION.SDK_INT >= 33) {
            settings.setAlgorithmicDarkeningAllowed(false);
        } else if (Build.VERSION.SDK_INT >= 29) {
            settings.setForceDark(WebSettings.FORCE_DARK_OFF);
        }
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);

        // Native Notification Bridge exposed directly to window.AndroidNotification
        webView.addJavascriptInterface(new NativeNotificationBridge(this), "AndroidNotification");
        // Call audio routing (window.AndroidAudio) — WebRTC in a WebView only
        // cancels echo properly when the phone is in the voice-call audio mode.
        webView.addJavascriptInterface(new NativeAudioBridge(this), "AndroidAudio");
        // Profile cover ko status bar (time) ke peeche tak le jaane ke liye (window.AndroidStatusBar)
        webView.addJavascriptInterface(new NativeStatusBarBridge(), "AndroidStatusBar");

        webView.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            // Android WebView bina poster wali video par apna grey "play"
            // icon dikhata hai (website me nahi aata). Transparent poster
            // dene se wo icon kabhi nahi dikhega — seedha video ka frame aayega.
            @Override
            public android.graphics.Bitmap getDefaultVideoPoster() {
                android.graphics.Bitmap b = android.graphics.Bitmap.createBitmap(1, 1, android.graphics.Bitmap.Config.ARGB_8888);
                b.eraseColor(Color.TRANSPARENT);
                return b;
            }

            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(() -> {
                    ensureRuntimePermissions();
                    request.grant(request.getResources());
                });
            }
        });

        ensureRuntimePermissions();
        initFirebaseMessaging();
        handleNotificationIntent(getIntent());
        handleLinkIntent(getIntent());
    }

    @Override
    public void onDestroy() {
        if (instance == this) instance = null;
        UploadNotificationReceiver.clearIfActive(this);
        try {
            Intent stop = new Intent(this, CallForegroundService.class);
            stop.setAction(CallForegroundService.ACTION_STOP);
            if (!isCallActive) startService(stop);
        } catch (Exception ignored) {}
        super.onDestroy();
    }

    private void startOrUpdateCallService(String action, String title, String body, boolean video, long startedAt) {
        try {
            Intent intent = new Intent(this, CallForegroundService.class);
            intent.setAction(action);
            intent.putExtra(CallForegroundService.EXTRA_TITLE, title != null ? title : "Ongoing call");
            intent.putExtra(CallForegroundService.EXTRA_BODY, body != null ? body : "Tap to return to the call");
            intent.putExtra(CallForegroundService.EXTRA_VIDEO, video);
            intent.putExtra(CallForegroundService.EXTRA_STARTED_AT, startedAt);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && CallForegroundService.ACTION_START.equals(action)) {
                startForegroundService(intent);
            } else {
                startService(intent);
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    private void stopCallServiceInternal() {
        try {
            Intent intent = new Intent(this, CallForegroundService.class);
            intent.setAction(CallForegroundService.ACTION_STOP);
            startService(intent);
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    @Override
    public void onBackPressed() {
        if (isCallActive) {
            // Signal WebView to minimize the active call overlay
            runOnUiThread(() -> {
                try {
                    getBridge().getWebView().evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('appCallBackPressed'));",
                        null
                    );
                } catch (Exception ignored) {}
            });

            // Enter Picture-in-Picture mode on Android 8.0+ if supported
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) {
                try {
                    enterPictureInPictureMode(buildCallPipParams());
                    return;
                } catch (Exception ignored) {}
            }

            // Fallback: move task to back so call audio stays alive in the background
            moveTaskToBack(true);
            return;
        }
        // Instagram jaisa: pichhle page par wapas jao; sabse pehle page par app band.
        try {
            WebView wv = getBridge().getWebView();
            if (wv != null && wv.canGoBack()) { wv.goBack(); return; }
        } catch (Exception ignored) {}
        super.onBackPressed();
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        // If user hits Home or Recent Apps during a call, enter PiP window like Messenger
        if (isCallActive && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) {
                try {
                    enterPictureInPictureMode(buildCallPipParams());
                } catch (Exception ignored) {}
            }
        }
    }

    /** PiP window for calls: 9:16 with an "End call" action next to the system expand button. */
    @androidx.annotation.RequiresApi(api = Build.VERSION_CODES.O)
    private PictureInPictureParams buildCallPipParams() {
        PictureInPictureParams.Builder pipBuilder = new PictureInPictureParams.Builder();
        pipBuilder.setAspectRatio(new Rational(9, 16));
        try {
            Intent hangup = new Intent(this, CallForegroundService.class);
            hangup.setAction(CallForegroundService.ACTION_HANGUP);
            PendingIntent hangupPi = PendingIntent.getService(this, 993, hangup,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            List<RemoteAction> actions = new ArrayList<>();
            actions.add(new RemoteAction(
                Icon.createWithResource(this, R.drawable.ic_call_end),
                "End call", "End call", hangupPi));
            pipBuilder.setActions(actions);
        } catch (Exception ignored) {}
        return pipBuilder.build();
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        runOnUiThread(() -> {
            try {
                getBridge().getWebView().evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('pipModeChanged', { detail: { isPip: " + isInPictureInPictureMode + " } }));",
                    null
                );
            } catch (Exception ignored) {}
        });
    }

    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm == null) return;

            // 1. General alerts (Messages, likes, comments)
            NotificationChannel alertsChannel = new NotificationChannel(
                CHANNEL_ALERTS,
                "Alerts & Messages",
                NotificationManager.IMPORTANCE_HIGH
            );
            alertsChannel.setDescription("Chat messages, likes, and mentions");
            alertsChannel.enableLights(true);
            alertsChannel.setLightColor(Color.MAGENTA);
            alertsChannel.enableVibration(true);
            alertsChannel.setShowBadge(true);
            nm.createNotificationChannel(alertsChannel);

            // 2. Incoming and Ongoing Calls Channel
            NotificationChannel callsChannel = new NotificationChannel(
                CHANNEL_CALLS,
                "Audio & Video Calls",
                NotificationManager.IMPORTANCE_HIGH
            );
            callsChannel.setDescription("Live audio/video call notifications");
            callsChannel.enableLights(true);
            callsChannel.setLightColor(Color.BLUE);
            callsChannel.enableVibration(true);
            callsChannel.setVibrationPattern(new long[]{0, 500, 500, 500});
            Uri ringtone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            if (ringtone != null) {
                AudioAttributes audioAttributes = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
                callsChannel.setSound(ringtone, audioAttributes);
            }
            nm.createNotificationChannel(callsChannel);

            // 3. Uploads Channel
            NotificationChannel uploadsChannel = new NotificationChannel(
                CHANNEL_UPLOADS,
                "Media Uploads",
                NotificationManager.IMPORTANCE_LOW
            );
            uploadsChannel.setDescription("Upload progress for reels and posts");
            nm.createNotificationChannel(uploadsChannel);
        }
    }

    /** Web page status bar ke peeche tak content dikha sake (profile cover photo). */
    public class NativeStatusBarBridge {
        private int savedOrientation = Integer.MIN_VALUE;
        private int savedUiFlags = 0;

        /** Video fullscreen: YouTube jaisa phone landscape me ghoomta hai aur status/navigation bar chhup jaate hain. */
        @JavascriptInterface
        public void setVideoFullscreen(final boolean on) {
            runOnUiThread(() -> {
                try {
                    android.view.Window w = getWindow();
                    android.view.View decor = w.getDecorView();
                    if (on) {
                        if (savedOrientation == Integer.MIN_VALUE) {
                            savedOrientation = getRequestedOrientation();
                            savedUiFlags = decor.getSystemUiVisibility();
                        }
                        setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                        decor.setSystemUiVisibility(savedUiFlags
                            | android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | android.view.View.SYSTEM_UI_FLAG_FULLSCREEN
                            | android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
                    } else if (savedOrientation != Integer.MIN_VALUE) {
                        setRequestedOrientation(savedOrientation);
                        decor.setSystemUiVisibility(savedUiFlags);
                        savedOrientation = Integer.MIN_VALUE;
                    }
                } catch (Exception ignored) {}
            });
        }

        /** Launch animation khatam: navigation bar wapas normal. */
        @JavascriptInterface
        public void setLaunchDone() {
            runOnUiThread(() -> endLaunchNavHidden());
        }

        @JavascriptInterface
        public int getHeightDp() {
            try {
                int id = getResources().getIdentifier("status_bar_height", "dimen", "android");
                if (id <= 0) return 0;
                float px = getResources().getDimensionPixelSize(id);
                return Math.round(px / getResources().getDisplayMetrics().density);
            } catch (Exception e) {
                return 0;
            }
        }

        @JavascriptInterface
        public void setOverlay(final boolean overlay) {
            runOnUiThread(() -> {
                try {
                    android.view.Window w = getWindow();
                    android.view.View decor = w.getDecorView();
                    int flags = decor.getSystemUiVisibility();
                    if (overlay) {
                        flags |= android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN;
                        flags &= ~android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                        w.setStatusBarColor(Color.TRANSPARENT);
                    } else {
                        flags &= ~android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN;
                        w.setStatusBarColor(Color.parseColor("#0B0B0F"));
                    }
                    decor.setSystemUiVisibility(flags);
                } catch (Exception ignored) {}
            });
        }
    }

    public class NativeNotificationBridge {
        private final Context context;

        public NativeNotificationBridge(Context context) {
            this.context = context;
        }

        @JavascriptInterface
        public boolean isNativeApp() {
            return true;
        }

        /** True jab app abhi-abhi call ke Answer/Join se khula ho (logo mat dikhao). */
        @JavascriptInterface
        public boolean isCallLaunch() {
            if (MainActivity.callLaunchAt > 0 && System.currentTimeMillis() - MainActivity.callLaunchAt < 15000) return true;
            try {
                MainActivity a = MainActivity.instance;
                if (a != null && a.getIntent() != null) {
                    String ca = a.getIntent().getStringExtra("callAction");
                    return "answer".equals(ca) || "join".equals(ca);
                }
            } catch (Exception ignored) {}
            return false;
        }

        @JavascriptInterface
        public void setWebReady() {
            MainActivity.isWebReady = true;
        }

        @JavascriptInterface
        public void setCallActive(boolean active, String title) {
            MainActivity.isCallActive = active;
            if (active) {
                CallForegroundService.hangupRequested = false;
                startOrUpdateCallService(
                    CallForegroundService.ACTION_START,
                    (title != null && !title.isEmpty()) ? title : "Ongoing call",
                    "Tap to return to the call",
                    title != null && title.toLowerCase().contains("video"),
                    System.currentTimeMillis()
                );
            } else {
                stopCallServiceInternal();
            }
            runOnUiThread(() -> {
                try {
                    if (active) {
                        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        if (wakeLock == null) {
                            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                            if (pm != null) {
                                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ar_pixelgram:call_wake");
                                wakeLock.acquire(4 * 60 * 60 * 1000L);
                            }
                        }
                    } else {
                        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        if (wakeLock != null && wakeLock.isHeld()) {
                            wakeLock.release();
                            wakeLock = null;
                        }
                    }
                } catch (Exception e) {
                    e.printStackTrace();
                }
            });
        }

        @JavascriptInterface
        public boolean getCallActive() {
            return MainActivity.isCallActive;
        }

        @JavascriptInterface
        public void showNotification(String title, String body, String tag, String url) {
            try {
                NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm == null) return;

                Intent intent = new Intent(context, MainActivity.class);
                intent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                if (url != null && !url.isEmpty()) {
                    intent.putExtra("target_url", url);
                    // Tap par app wahi page khole
                    intent.putExtra("notifUrl", url);
                }
                PendingIntent pi = PendingIntent.getActivity(
                    context,
                    notifIdSeq.incrementAndGet(),
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0)
                );

                NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ALERTS)
                    .setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                    .setPriority(NotificationCompat.PRIORITY_MAX)
                    .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                    .setAutoCancel(true)
                    .setContentIntent(pi)
                    .setDefaults(NotificationCompat.DEFAULT_ALL);

                int id = (tag != null && !tag.isEmpty()) ? Math.abs(tag.hashCode()) : notifIdSeq.incrementAndGet();
                nm.notify(tag, id, builder.build());
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public void showCallNotification(String title, String body, String tag, boolean isOngoing) {
            if (isOngoing) {
                // Ongoing calls are owned by the foreground service so they survive
                // back press / app backgrounding just like Messenger.
                MainActivity.isCallActive = true;
                try {
                    NotificationManager rn = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                    if (rn != null) rn.cancel(4321);
                } catch (Exception ignored) {}
                startOrUpdateCallService(
                    CallForegroundService.ACTION_UPDATE,
                    title,
                    body,
                    title != null && title.toLowerCase().contains("video"),
                    0L
                );
                return;
            }
            try {
                NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm == null) return;

                Intent intent = new Intent(context, MainActivity.class);
                intent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                PendingIntent pi = PendingIntent.getActivity(
                    context,
                    999,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0)
                );

                NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_CALLS)
                    .setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setPriority(NotificationCompat.PRIORITY_MAX)
                    .setCategory(NotificationCompat.CATEGORY_CALL)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                    .setOngoing(isOngoing)
                    .setAutoCancel(!isOngoing)
                    .setContentIntent(pi);

                if (!isOngoing) {
                    builder.setDefaults(NotificationCompat.DEFAULT_ALL);
                }

                // Same id Firebase uses, so the ring notification and this one
                // replace each other instead of showing twice for one call.
                nm.notify(tag, CALL_NOTIF_ID, builder.build());
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public void showUploadNotification(int progress, String title, String body) {
            showUploadProgress(progress, title, body, "/", progress >= 100 ? "complete" : "uploading");
        }

        /** Upload progress: hata nahi sakte jab tak upload chal raha hai; tap par wahi page khulta hai. */
        @JavascriptInterface
        public void showUploadProgress(int progress, String title, String body, String url, String state) {
            UploadNotificationReceiver.show(context, progress, title, body, url, state);
        }

        /**
         * Reel ko WhatsApp Status par lagana (Instagram jaisa): video download karke
         * seedha WhatsApp ke status screen par bhejta hai, caption me reel ka link.
         */
        @JavascriptInterface
        public boolean canShareToWhatsAppStatus() {
            return true;
        }

        @JavascriptInterface
        public void shareVideoToWhatsAppStatus(final String videoUrl, final String caption) {
            shareReelToStatus(videoUrl, false, null, null);
        }

        /** Instagram jaisa: video par creator ki DP + @username + "View on Pixelgram" chhap ke status. */
        @JavascriptInterface
        public void shareVideoToWhatsAppStatusWithBadge(final String videoUrl, final String caption,
                                                       final String username, final String avatarUrl) {
            shareReelToStatus(videoUrl, true, username, avatarUrl);
        }

        private void shareReelToStatus(final String videoUrl, final boolean withBadge,
                                       final String username, final String avatarUrl) {
            new Thread(() -> {
                java.io.File out = null;
                try {
                    java.io.File dir = new java.io.File(context.getCacheDir(), "wa_share");
                    if (!dir.exists()) dir.mkdirs();
                    java.io.File[] old = dir.listFiles();
                    if (old != null) for (java.io.File f : old) f.delete();
                    out = new java.io.File(dir, "pixelgram_reel_" + System.currentTimeMillis() + ".mp4");

                    String current = videoUrl;
                    java.net.HttpURLConnection conn = null;
                    for (int i = 0; i < 5; i++) {
                        conn = (java.net.HttpURLConnection) new java.net.URL(current).openConnection();
                        conn.setInstanceFollowRedirects(true);
                        conn.setConnectTimeout(20000);
                        conn.setReadTimeout(60000);
                        int code = conn.getResponseCode();
                        if (code >= 300 && code < 400 && conn.getHeaderField("Location") != null) {
                            current = new java.net.URL(new java.net.URL(current), conn.getHeaderField("Location")).toString();
                            conn.disconnect();
                            continue;
                        }
                        if (code < 200 || code >= 300) throw new java.io.IOException("HTTP " + code);
                        break;
                    }
                    try (java.io.InputStream in = conn.getInputStream();
                         java.io.FileOutputStream fos = new java.io.FileOutputStream(out)) {
                        byte[] buf = new byte[64 * 1024];
                        int n;
                        while ((n = in.read(buf)) != -1) fos.write(buf, 0, n);
                        fos.flush();
                    } finally {
                        conn.disconnect();
                    }
                    if (out.length() < 1000) {
                        throw new java.io.IOException("File download incomplete: " + out.length());
                    }
                    out.setReadable(true, false);
                    final java.io.File original = out;
                    if (withBadge) {
                        notifyWaShare("processing");
                        WaStatusWatermark.apply(context, original, username, avatarUrl, result -> {
                            java.io.File toShare = result != null ? result : original;
                            if (result != null) original.delete();
                            try {
                                Uri u = androidx.core.content.FileProvider.getUriForFile(
                                    context, context.getPackageName() + ".fileprovider", toShare);
                                openWhatsAppStatus(u);
                            } catch (Exception e) {
                                e.printStackTrace();
                                notifyWaShare("error");
                            }
                        });
                        return;
                    }
                    final Uri uri = androidx.core.content.FileProvider.getUriForFile(
                        context, context.getPackageName() + ".fileprovider", out);
                    runOnUiThread(() -> openWhatsAppStatus(uri));
                } catch (Exception e) {
                    e.printStackTrace();
                    if (out != null) out.delete();
                    notifyWaShare("error");
                }
            }).start();
        }

        private void openWhatsAppStatus(Uri uri) {
            String[] packages = new String[] { "com.whatsapp", "com.whatsapp.w4b" };
            for (String pkg : packages) {
                try {
                    // ACTION_SEND with status@broadcast loads directly into WhatsApp Status editor
                    Intent intent = new Intent(Intent.ACTION_SEND);
                    intent.setType("video/mp4");
                    intent.putExtra(Intent.EXTRA_STREAM, uri);
                    // Crucial: NO EXTRA_TEXT so video plays clean without bottom text caption
                    intent.putExtra("jid", "status@broadcast");
                    intent.setPackage(pkg);
                    intent.setClipData(android.content.ClipData.newRawUri("Pixelgram Reel", uri));
                    try {
                        context.grantUriPermission(pkg, uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    } catch (Exception ignored) {}
                    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

                    startActivity(intent);
                    notifyWaShare("opened");
                    return;
                } catch (android.content.ActivityNotFoundException ignored) {
                    // try next WhatsApp variant (e.g. WhatsApp Business)
                } catch (Exception e) {
                    e.printStackTrace();
                }
            }
            notifyWaShare("no_whatsapp");
        }

        private void notifyWaShare(final String status) {
            runOnUiThread(() -> {
                try {
                    getBridge().getWebView().evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('pixelgram-wa-status',{detail:'" + status + "'}))",
                        null
                    );
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public String getFcmToken() {
            try {
                return context.getSharedPreferences("ar_pixelgram_push", MODE_PRIVATE)
                    .getString("fcm_token", "");
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void startCallService(String title, String body, boolean video, double startedAt) {
            MainActivity.isCallActive = true;
            CallForegroundService.hangupRequested = false;
            long started = startedAt > 0 ? (long) startedAt : System.currentTimeMillis();
            startOrUpdateCallService(CallForegroundService.ACTION_START, title, body, video, started);
        }

        @JavascriptInterface
        public void updateCallService(String title, String body, boolean video, double startedAt) {
            long started = startedAt > 0 ? (long) startedAt : System.currentTimeMillis();
            startOrUpdateCallService(CallForegroundService.ACTION_UPDATE, title, body, video, started);
        }

        @JavascriptInterface
        public void stopCallService() {
            MainActivity.isCallActive = false;
            stopCallServiceInternal();
        }

        @JavascriptInterface
        public void showNotification(String title, String body, String tag, String url, String icon) {
            showNotification(title, body, tag, url);
        }

        @JavascriptInterface
        public void showCallNotification(String title, String body, String tag, boolean isOngoing, String icon) {
            showCallNotification(title, body, tag, isOngoing);
        }

        /** Web app reads (once) the notification action that opened the app. */
        @JavascriptInterface
        public String getPendingNotificationAction() {
            String a = MainActivity.lastNotificationAction;
            MainActivity.lastNotificationAction = null;
            return a != null ? a : "";
        }

        @JavascriptInterface
        public void dismissNotification(String tag) {
            try {
                NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm == null) return;

                nm.cancel(4321);
                if (tag != null && !tag.isEmpty()) {
                    nm.cancel(tag, 7777);
                    nm.cancel(tag, 8888);
                    nm.cancel(tag, Math.abs(tag.hashCode()));
                    nm.cancel(7777);
                } else {
                    nm.cancelAll();
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }
    }

    

    /**
     * Routes call audio the way a native messenger does: puts the audio manager
     * in MODE_IN_COMMUNICATION while a call is live (enables the platform echo
     * canceller / noise suppressor) and switches between the earpiece and the
     * loudspeaker. Exposed to the web layer as window.AndroidAudio.
     */
    public class NativeAudioBridge {
        private final Context context;

        public NativeAudioBridge(Context context) {
            this.context = context;
        }

        private android.media.AudioManager audioManager() {
            return (android.media.AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        }

        @JavascriptInterface
        public void setCallAudioActive(boolean active) {
            try {
                android.media.AudioManager am = audioManager();
                if (am == null) return;
                if (active) {
                    am.setMode(android.media.AudioManager.MODE_IN_COMMUNICATION);
                } else {
                    am.setSpeakerphoneOn(false);
                    am.setMode(android.media.AudioManager.MODE_NORMAL);
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public void setSpeakerphoneOn(boolean on) {
            try {
                android.media.AudioManager am = audioManager();
                if (am == null) return;
                if (am.getMode() != android.media.AudioManager.MODE_IN_COMMUNICATION) {
                    am.setMode(android.media.AudioManager.MODE_IN_COMMUNICATION);
                }
                am.setSpeakerphoneOn(on);
            } catch (Exception e) {
                e.printStackTrace();
            }
        }
    }

    private void ensureRuntimePermissions() {
        List<String> needed = new ArrayList<>();
        addIfMissing(needed, Manifest.permission.CAMERA);
        addIfMissing(needed, Manifest.permission.RECORD_AUDIO);
        addIfMissing(needed, Manifest.permission.MODIFY_AUDIO_SETTINGS);

        if (Build.VERSION.SDK_INT >= 33) {
            addIfMissing(needed, Manifest.permission.POST_NOTIFICATIONS);
            addIfMissing(needed, Manifest.permission.READ_MEDIA_IMAGES);
            addIfMissing(needed, Manifest.permission.READ_MEDIA_VIDEO);
            addIfMissing(needed, Manifest.permission.READ_MEDIA_AUDIO);
        } else {
            addIfMissing(needed, Manifest.permission.READ_EXTERNAL_STORAGE);
            addIfMissing(needed, Manifest.permission.WRITE_EXTERNAL_STORAGE);
        }

        if (!needed.isEmpty()) {
            ActivityCompat.requestPermissions(this, needed.toArray(new String[0]), PERMISSION_REQUEST_CODE);
        }
    }

    private void addIfMissing(List<String> list, String permission) {
        if (ContextCompat.checkSelfPermission(this, permission) != PackageManager.PERMISSION_GRANTED) {
            list.add(permission);
        }
    }
}
