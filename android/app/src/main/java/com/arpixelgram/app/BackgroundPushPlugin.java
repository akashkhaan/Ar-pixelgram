package com.arpixelgram.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Locale;

/**
 * App band (recents se hata diya) hone par bhi message/call notification aaye,
 * iske liye phone ki battery-restriction aur Oppo/Vivo/Xiaomi jaisi companies ka
 * "auto-start" page user ko ek tap me kholta hai.
 */
@CapacitorPlugin(name = "BackgroundPush")
public class BackgroundPushPlugin extends Plugin {

    /** Company ke hisaab se auto-start / background-run settings pages. */
    private static final String[][] AUTOSTART = {
        // Oppo / Realme / OnePlus (ColorOS)
        {"com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"},
        {"com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"},
        {"com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"},
        {"com.coloros.oppoguardelf", "com.coloros.powermanager.fuelgaue.PowerUsageModelActivity"},
        {"com.oplus.battery", "com.oplus.powermanager.fuelgaue.PowerControlActivity"},
        {"com.oneplus.security", "com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity"},
        // Xiaomi / Redmi / Poco
        {"com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"},
        // Vivo / iQOO
        {"com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"},
        {"com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"},
        {"com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager"},
        // Huawei / Honor
        {"com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
        {"com.huawei.systemmanager", "com.huawei.systemmanager.optimize.process.ProtectActivity"},
        // Asus
        {"com.asus.mobilemanager", "com.asus.mobilemanager.autostart.AutoStartActivity"},
        // Samsung (battery / never sleeping apps)
        {"com.samsung.android.lool", "com.samsung.android.sm.battery.ui.BatteryActivity"},
    };

    private boolean isIgnoringBattery() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        try {
            PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
        } catch (Exception e) {
            return true;
        }
    }

    private Intent findAutoStartIntent() {
        PackageManager pm = getContext().getPackageManager();
        for (String[] c : AUTOSTART) {
            Intent i = new Intent();
            i.setComponent(new ComponentName(c[0], c[1]));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                if (pm.resolveActivity(i, PackageManager.MATCH_DEFAULT_ONLY) != null) return i;
            } catch (Exception ignored) {}
        }
        return null;
    }

    private static boolean isAggressiveMaker() {
        String m = (Build.MANUFACTURER + " " + Build.BRAND).toLowerCase(Locale.ROOT);
        String[] makers = {"oppo", "realme", "oneplus", "vivo", "iqoo", "xiaomi", "redmi", "poco",
            "huawei", "honor", "asus", "samsung", "tecno", "infinix", "itel", "lenovo", "meizu", "nothing"};
        for (String k : makers) if (m.contains(k)) return true;
        return false;
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        JSObject r = new JSObject();
        r.put("ignoringBattery", isIgnoringBattery());
        r.put("notificationsEnabled", NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        r.put("hasAutoStartPage", findAutoStartIntent() != null);
        r.put("aggressiveMaker", isAggressiveMaker());
        r.put("manufacturer", Build.MANUFACTURER);
        call.resolve(r);
    }

    /** Android ka apna "Allow / Deny" popup — user ko bas Allow dabana hai. */
    @SuppressLint("BatteryLife")
    @PluginMethod
    public void requestIgnoreBattery(PluginCall call) {
        JSObject r = new JSObject();
        if (isIgnoringBattery()) { r.put("opened", false); r.put("already", true); call.resolve(r); return; }
        Activity a = getActivity();
        try {
            Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            i.setData(Uri.parse("package:" + getContext().getPackageName()));
            a.startActivity(i);
            r.put("opened", true);
        } catch (Exception e) {
            try {
                a.startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
                r.put("opened", true);
            } catch (Exception e2) {
                r.put("opened", openAppDetails());
            }
        }
        call.resolve(r);
    }

    @PluginMethod
    public void openAutoStart(PluginCall call) {
        JSObject r = new JSObject();
        Intent i = findAutoStartIntent();
        boolean opened = false;
        if (i != null) {
            try { getActivity().startActivity(i); opened = true; r.put("kind", "autostart"); }
            catch (Exception ignored) {}
        }
        if (!opened) { opened = openAppDetails(); r.put("kind", "app-details"); }
        r.put("opened", opened);
        call.resolve(r);
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        JSObject r = new JSObject();
        boolean opened = false;
        try {
            Intent i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            i.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
            i.putExtra("app_package", getContext().getPackageName());
            i.putExtra("app_uid", getContext().getApplicationInfo().uid);
            getActivity().startActivity(i);
            opened = true;
        } catch (Exception e) {
            opened = openAppDetails();
        }
        r.put("opened", opened);
        call.resolve(r);
    }

    private boolean openAppDetails() {
        try {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            i.setData(Uri.parse("package:" + getContext().getPackageName()));
            getActivity().startActivity(i);
            return true;
        } catch (Exception e) {
            return false;
        }
    }
}
