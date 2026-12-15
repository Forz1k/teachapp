package ru.myteachapp.matchlauncher;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;
import android.widget.Toast;
import java.util.ArrayList;
import java.util.List;

/** No services or network traffic. HOME selection always remains an OS decision. */
public final class MainActivity extends Activity {
    private static final String CHROME = "com.android.chrome";
    private SharedPreferences prefs;
    private boolean fullscreen;
    private boolean receiverRegistered;
    private TextView battery, homeStatus, browserStatus;
    private Button openChrome, fullscreenButton;
    private final BroadcastReceiver batteryReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (Intent.ACTION_BATTERY_CHANGED.equals(intent.getAction())) updateBattery(intent);
        }
    };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.activity_main);
        prefs = getSharedPreferences("launcher", MODE_PRIVATE);
        try { fullscreen = prefs.getBoolean("fullscreen", true); }
        catch (ClassCastException badSetting) { fullscreen = true; prefs.edit().remove("fullscreen").apply(); }
        battery = (TextView) findViewById(R.id.battery_status);
        homeStatus = (TextView) findViewById(R.id.home_status);
        browserStatus = (TextView) findViewById(R.id.browser_status);
        openChrome = (Button) findViewById(R.id.open_chrome);
        fullscreenButton = (Button) findViewById(R.id.fullscreen);
        ((TextView) findViewById(R.id.device_status)).setText(getString(R.string.device, Build.VERSION.RELEASE, Build.VERSION.SDK_INT));
        battery.setText(R.string.battery_unknown);
        openChrome.setOnClickListener(v -> launchChrome());
        findViewById(R.id.setup_home).setOnClickListener(v -> chooseDefaultHome());
        findViewById(R.id.other_home).setOnClickListener(v -> openOtherHome());
        findViewById(R.id.system_settings).setOnClickListener(v -> openSettings());
        fullscreenButton.setOnClickListener(v -> {
            fullscreen = !fullscreen;
            prefs.edit().putBoolean("fullscreen", fullscreen).apply();
            applyFullscreen();
        });
        applyFullscreen();
    }

    @Override protected void onStart() {
        super.onStart();
        // Sticky system broadcast; no timer, no wake lock.
        registerReceiver(batteryReceiver, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        receiverRegistered = true;
    }

    @Override protected void onStop() {
        if (receiverRegistered) {
            unregisterReceiver(batteryReceiver);
            receiverRegistered = false;
        }
        super.onStop();
    }

    @Override protected void onResume() {
        super.onResume();
        updateHomeStatus();
        updateChromeStatus();
        applyFullscreen();
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused && fullscreenButton != null) applyFullscreen();
    }

    private void applyFullscreen() {
        int flags = fullscreen ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY : 0;
        getWindow().getDecorView().setSystemUiVisibility(flags);
        fullscreenButton.setText(fullscreen ? R.string.full_on : R.string.full_off);
    }

    private Intent homeIntent() {
        return new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
    }

    private void updateHomeStatus() {
        ResolveInfo result = getPackageManager().resolveActivity(homeIntent(), PackageManager.MATCH_DEFAULT_ONLY);
        if (result == null || result.activityInfo == null) homeStatus.setText(R.string.home_unknown);
        else homeStatus.setText(getPackageName().equals(result.activityInfo.packageName)
                ? R.string.home_active : R.string.home_inactive);
    }

    private void updateChromeStatus() {
        PackageManager pm = getPackageManager();
        boolean available = pm.getLaunchIntentForPackage(CHROME) != null;
        openChrome.setEnabled(available);
        if (!available) { browserStatus.setText(R.string.chrome_missing); return; }
        try {
            PackageInfo info = pm.getPackageInfo(CHROME, 0);
            if (info.versionName == null) browserStatus.setText(R.string.chrome_unknown);
            else browserStatus.setText(getString(R.string.chrome_ready, info.versionName));
        } catch (PackageManager.NameNotFoundException absent) { browserStatus.setText(R.string.chrome_unknown); }
    }

    private void updateBattery(Intent intent) {
        int level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
        int scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, -1);
        if (level < 0 || scale <= 0 || level > scale) { battery.setText(R.string.battery_unknown); return; }
        boolean plugged = intent.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0;
        battery.setText(getString(R.string.battery, Math.round(100f * level / scale),
                getString(plugged ? R.string.battery_charging : R.string.battery_unplugged)));
    }

    private boolean open(Intent intent) {
        try { startActivity(intent); return true; }
        catch (ActivityNotFoundException | SecurityException unavailable) { return false; }
    }

    private void launchChrome() {
        Intent launch = getPackageManager().getLaunchIntentForPackage(CHROME);
        // No fabricated LIVE route, no automatic tab opening, no access to credentials.
        if (launch == null || !open(launch)) {
            updateChromeStatus();
            Toast.makeText(this, R.string.cannot_open, Toast.LENGTH_SHORT).show();
        }
    }

    private void chooseDefaultHome() {
        // Vendor implementations differ. If the HOME settings action is absent,
        // clear defaults manually in the OS application-details UI.
        if (open(new Intent("android.settings.HOME_SETTINGS"))) return;
        new AlertDialog.Builder(this).setTitle(R.string.home_help_title).setMessage(R.string.home_help)
            .setPositiveButton(R.string.app_info, (dialog, which) -> openAppInfo())
            .setNegativeButton(R.string.cancel, null).show();
    }

    private void openAppInfo() {
        Intent info = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", getPackageName(), null));
        if (!open(info)) openSettings();
    }

    private void openSettings() {
        if (!open(new Intent(Settings.ACTION_SETTINGS)))
            Toast.makeText(this, R.string.settings_failed, Toast.LENGTH_LONG).show();
    }

    private void openOtherHome() {
        PackageManager pm = getPackageManager();
        List<ResolveInfo> candidates = pm.queryIntentActivities(homeIntent(), PackageManager.MATCH_DEFAULT_ONLY);
        final List<ComponentName> components = new ArrayList<>();
        List<CharSequence> labels = new ArrayList<>();
        for (ResolveInfo item : candidates) {
            if (item.activityInfo == null || getPackageName().equals(item.activityInfo.packageName)
                    || !item.activityInfo.exported || !item.activityInfo.enabled) continue;
            components.add(new ComponentName(item.activityInfo.packageName, item.activityInfo.name));
            labels.add(item.loadLabel(pm) + " (" + item.activityInfo.packageName + ")");
        }
        if (components.isEmpty()) {
            Toast.makeText(this, R.string.no_other_home, Toast.LENGTH_LONG).show();
            openSettings();
            return;
        }
        new AlertDialog.Builder(this).setTitle(R.string.home_dialog)
            .setItems(labels.toArray(new CharSequence[0]), (dialog, which) -> {
                Intent target = homeIntent().setComponent(components.get(which)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (!open(target)) Toast.makeText(this, R.string.cannot_open, Toast.LENGTH_LONG).show();
            }).setNegativeButton(R.string.cancel, null).show();
    }
}
