import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const manifestPath = path.resolve(
  process.cwd(),
  'android/app/src/main/AndroidManifest.xml'
);

if (!fs.existsSync(manifestPath)) {
  console.error(`AndroidManifest.xml not found at ${manifestPath}`);
  process.exit(1);
}

let manifest = fs.readFileSync(manifestPath, 'utf8');

const requiredPermissions = [
  { name: 'android.permission.INTERNET' },
  { name: 'android.permission.ACCESS_COARSE_LOCATION' },
  { name: 'android.permission.ACCESS_FINE_LOCATION' },
  { name: 'android.permission.ACCESS_WIFI_STATE' },
  { name: 'android.permission.ACCESS_NETWORK_STATE' },
  { name: 'android.permission.WAKE_LOCK' },
  { name: 'android.permission.QUERY_ALL_PACKAGES' },
  { name: 'android.permission.REQUEST_DELETE_PACKAGES' },
  { name: 'android.permission.BLUETOOTH', maxSdk: 30 },
  { name: 'android.permission.BLUETOOTH_ADMIN', maxSdk: 30 },
  { name: 'android.permission.BLUETOOTH_CONNECT' },
  { name: 'android.permission.REQUEST_INSTALL_PACKAGES' },
];

for (const perm of requiredPermissions) {
  if (!manifest.includes(perm.name)) {
    const maxSdkAttr = perm.maxSdk ? ` android:maxSdkVersion="${perm.maxSdk}"` : '';
    manifest = manifest.replace(
      '<application',
      `    <uses-permission android:name="${perm.name}"${maxSdkAttr} />\n    <application`
    );
  }
}

const tvFeatures = [
  '<uses-feature android:name="android.hardware.touchscreen" android:required="false" />',
  '<uses-feature android:name="android.software.leanback" android:required="false" />',
  '<uses-feature android:name="android.hardware.location.network" android:required="false" />',
];

for (const feature of tvFeatures) {
  const featureName = feature.match(/android:name="([^"]+)"/)?.[1];
  if (featureName && !manifest.includes(featureName)) {
    manifest = manifest.replace('<application', `    ${feature}\n    <application`);
  }
}

// Package visibility queries for Android 11+ (Leanback & Standard launchers + Settings + Bluetooth + Live TV / Inputs)
const queriesBlock = `    <queries>
        <package android:name="com.android.tv.settings" />
        <package android:name="com.android.settings" />
        <package android:name="com.google.android.tv" />
        <package android:name="com.android.tv" />
        <intent>
            <action android:name="android.settings.SETTINGS" />
        </intent>
        <intent>
            <action android:name="android.settings.BLUETOOTH_SETTINGS" />
        </intent>
        <intent>
            <action android:name="android.settings.WIFI_SETTINGS" />
        </intent>
        <intent>
            <action android:name="android.settings.DISPLAY_SETTINGS" />
        </intent>
        <intent>
            <action android:name="android.settings.APPLICATION_DETAILS_SETTINGS" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="content" android:host="android.media.tv" />
        </intent>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.LEANBACK_LAUNCHER" />
        </intent>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.LAUNCHER" />
        </intent>
    </queries>`;

if (/<queries>[\s\S]*?<\/queries>/.test(manifest)) {
  manifest = manifest.replace(/<queries>[\s\S]*?<\/queries>/, queriesBlock.trimStart());
} else {
  manifest = manifest.replace('<application', `${queriesBlock}\n    <application`);
}

if (manifest.includes('android:allowBackup="true"')) {
  manifest = manifest.replace('android:allowBackup="true"', 'android:allowBackup="false"');
} else if (!manifest.includes('android:allowBackup=')) {
  manifest = manifest.replace(
    '<application',
    '<application\n        android:allowBackup="false"'
  );
}

if (!manifest.includes('android:hardwareAccelerated=')) {
  manifest = manifest.replace(
    '<application',
    '<application\n        android:hardwareAccelerated="true"'
  );
} else {
  manifest = manifest.replace(
    /android:hardwareAccelerated="[^"]*"/,
    'android:hardwareAccelerated="true"'
  );
}

if (manifest.includes('android:banner=')) {
  manifest = manifest.replace(/android:banner="[^"]*"/, 'android:banner="@drawable/tv_banner"');
} else {
  manifest = manifest.replace(
    '<application',
    '<application\n        android:banner="@drawable/tv_banner"'
  );
}

const twoIntentFilters = `            <!-- Filter 1: For the app drawer (LEANBACK_LAUNCHER) -->
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
                <category android:name="android.intent.category.LEANBACK_LAUNCHER" />
            </intent-filter>

            <!-- Filter 2: To be a Home screen (HOME + LEANBACK_HOME) -->
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.HOME" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.LEANBACK_HOME" />
            </intent-filter>`;

const ensureActivityAttr = (tag, attr, value) => {
  const attrPattern = new RegExp(`\\b${attr.replace(':', '\\:')}\\s*=\\s*"[^"]*"`);
  if (attrPattern.test(tag)) {
    return tag.replace(attrPattern, `${attr}="${value}"`);
  }
  return tag.replace(/>$/, `\n            ${attr}="${value}">`);
};

const mainActivityPattern =
  /(<activity\b[^>]*android:name="[^"]*\.MainActivity"[^>]*>)([\s\S]*?)(<\/activity>)/;

if (mainActivityPattern.test(manifest)) {
  manifest = manifest.replace(
    mainActivityPattern,
    (_full, openTag, activityBody, closeTag) => {
      let updatedOpenTag = ensureActivityAttr(openTag, 'android:exported', 'true');
      updatedOpenTag = ensureActivityAttr(updatedOpenTag, 'android:hardwareAccelerated', 'true');
      updatedOpenTag = ensureActivityAttr(updatedOpenTag, 'android:launchMode', 'singleTask');
      updatedOpenTag = ensureActivityAttr(updatedOpenTag, 'android:theme', '@style/AppTheme.NoActionBar');
      updatedOpenTag = ensureActivityAttr(updatedOpenTag, 'android:stateNotNeeded', 'true');
      updatedOpenTag = ensureActivityAttr(updatedOpenTag, 'android:clearTaskOnLaunch', 'true');
      updatedOpenTag = ensureActivityAttr(updatedOpenTag, 'android:resumeWhilePausing', 'true');
      updatedOpenTag = ensureActivityAttr(updatedOpenTag, 'android:excludeFromRecents', 'true');
      updatedOpenTag = ensureActivityAttr(updatedOpenTag, 'android:windowSoftInputMode', 'adjustPan');
      updatedOpenTag = ensureActivityAttr(
        updatedOpenTag,
        'android:configChanges',
        'orientation|keyboardHidden|keyboard|screenSize|locale|smallestScreenSize|screenLayout|uiMode|navigation|density|touchscreen|fontScale|layoutDirection'
      );

      const cleanedBody = activityBody
        .replace(/<!--\s*Filter [12]:[^>]*-->\s*/g, '')
        .replace(/<intent-filter\b[^>]*>[\s\S]*?<\/intent-filter>\s*/g, (filterBlock) =>
          filterBlock.includes('android.intent.action.MAIN') ? '' : filterBlock
        )
        .trim();

      const bodyWithFilters = cleanedBody
        ? `${twoIntentFilters}\n\n            ${cleanedBody}`
        : twoIntentFilters;

      return `${updatedOpenTag}\n\n${bodyWithFilters}\n\n        ${closeTag}`;
    }
  );
} else {
  console.warn('Warning: Could not locate .MainActivity in AndroidManifest.xml');
}

fs.writeFileSync(manifestPath, manifest, 'utf8');
console.log('Patched AndroidManifest.xml with separate LAUNCHER/LEANBACK_LAUNCHER & HOME/LEANBACK_HOME filters, Package queries & permissions.');

// Enable Kotlin Android plugin in Gradle aligned with Capacitor 8 / Java 21
const rootGradlePath = path.resolve(process.cwd(), 'android/build.gradle');
if (fs.existsSync(rootGradlePath)) {
  let rootGradle = fs.readFileSync(rootGradlePath, 'utf8');
  if (!rootGradle.includes('kotlin-gradle-plugin')) {
    rootGradle = rootGradle.replace(
      /classpath\s+['"]com\.android\.tools\.build:gradle:[^'"]+['"]/,
      (match) => `${match}\n        classpath 'org.jetbrains.kotlin:kotlin-gradle-plugin:2.0.21'`
    );
    fs.writeFileSync(rootGradlePath, rootGradle, 'utf8');
    console.log('Added kotlin-gradle-plugin to android/build.gradle.');
  }
}

const appGradlePath = path.resolve(process.cwd(), 'android/app/build.gradle');
if (fs.existsSync(appGradlePath)) {
  let appGradle = fs.readFileSync(appGradlePath, 'utf8');

  if (!appGradle.includes('kotlin-android')) {
    appGradle = appGradle.replace(
      "apply plugin: 'com.android.application'",
      "apply plugin: 'com.android.application'\napply plugin: 'kotlin-android'"
    );
  }

  if (!appGradle.includes('kotlinOptions')) {
    appGradle = appGradle.replace(
      /android\s*\{/,
      `android {\n    compileOptions {\n        sourceCompatibility JavaVersion.VERSION_21\n        targetCompatibility JavaVersion.VERSION_21\n    }\n    kotlinOptions {\n        jvmTarget = '21'\n    }`
    );
  }

  const versionName = process.env.ANDROID_VERSION_NAME;
  const versionCode = process.env.ANDROID_VERSION_CODE;
  if (versionName && versionCode) {
    appGradle = appGradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
    appGradle = appGradle.replace(/versionName\s+"[^"]+"/, `versionName "${versionName}"`);
    console.log(`Patched build.gradle to versionName "${versionName}" (versionCode ${versionCode}).`);
  }

  fs.writeFileSync(appGradlePath, appGradle, 'utf8');
  console.log('Configured kotlin-android & Java 21 compatibility in android/app/build.gradle.');
}

// Verify bundled assets & capacitor.config.json point strictly to local assets (no remote server.url)
const capAssetsDir = path.resolve(process.cwd(), 'android/app/src/main/assets');
const capConfigJsonPath = path.join(capAssetsDir, 'capacitor.config.json');
if (fs.existsSync(capConfigJsonPath)) {
  try {
    const capConfig = JSON.parse(fs.readFileSync(capConfigJsonPath, 'utf8'));
    capConfig.webDir = 'dist';
    capConfig.loggingBehavior = 'production';
    capConfig.server = {
      ...(capConfig.server || {}),
      androidScheme: 'https',
      hostname: 'localhost',
    };
    if ('url' in capConfig.server) {
      delete capConfig.server.url;
    }
    capConfig.android = {
      ...(capConfig.android || {}),
      allowMixedContent: false,
      backgroundColor: '#050608',
      loggingBehavior: 'production',
      webContentsDebuggingEnabled: true,
    };
    fs.writeFileSync(capConfigJsonPath, JSON.stringify(capConfig, null, 2) + '\n', 'utf8');
    console.log('Verified android/app/src/main/assets/capacitor.config.json points to local assets (no remote server.url).');
  } catch (err) {
    console.warn(`Warning: Failed to sanitize capacitor.config.json: ${err instanceof Error ? err.message : String(err)}`);
  }
} else {
  console.warn(`Warning: capacitor.config.json not found at ${capConfigJsonPath}; run npx cap sync android before patching.`);
}

const bundledIndexHtmlPath = path.join(capAssetsDir, 'public/index.html');
if (fs.existsSync(bundledIndexHtmlPath)) {
  console.log('Verified bundled web assets exist at android/app/src/main/assets/public/index.html.');
} else {
  console.warn(`Warning: Bundled web assets missing at ${bundledIndexHtmlPath}; run npm run build && npx cap sync android.`);
}

// Generate native Capacitor plugins (TvSystemSettingsPlugin.java + TvAppsPlugin.kt)
const javaPkgDir = path.resolve(
  process.cwd(),
  'android/app/src/main/java/com/ambient/tvlauncher'
);

if (fs.existsSync(javaPkgDir)) {
  const settingsPluginPath = path.join(javaPkgDir, 'TvSystemSettingsPlugin.java');
  const settingsPluginJava = `package com.ambient.tvlauncher;

import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothClass;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.tv.TvContract;
import android.media.tv.TvInputInfo;
import android.media.tv.TvInputManager;
import android.net.ConnectivityManager;
import android.net.LinkAddress;
import android.net.LinkProperties;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkInfo;
import android.net.Uri;
import android.net.wifi.ScanResult;
import android.net.wifi.WifiInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Base64;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebView;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.reflect.Method;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(
    name = "TvSystemSettings",
    permissions = {
        @Permission(
            strings = { "android.permission.BLUETOOTH_CONNECT" },
            alias = "bluetooth"
        ),
        @Permission(
            strings = { "android.permission.ACCESS_FINE_LOCATION" },
            alias = "wifiLocation"
        )
    }
)
public class TvSystemSettingsPlugin extends Plugin {
    private static final String PREFS_NAME = "ambient_tv_prefs";
    private static final String KEY_PREVENT_STOCK_AMBIENT = "prevent_stock_ambient_mode";

    private boolean hasBluetoothConnectPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return true;
        }
        return ContextCompat.checkSelfPermission(
            getContext(),
            "android.permission.BLUETOOTH_CONNECT"
        ) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean hasFineLocationPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            return true;
        }
        return ContextCompat.checkSelfPermission(
            getContext(),
            "android.permission.ACCESS_FINE_LOCATION"
        ) == PackageManager.PERMISSION_GRANTED;
    }

    private BluetoothAdapter resolveBluetoothAdapter() {
        BluetoothManager btManager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        if (btManager != null && btManager.getAdapter() != null) {
            return btManager.getAdapter();
        }
        return BluetoothAdapter.getDefaultAdapter();
    }

    private String launchSettingsAction(String action) {
        PackageManager pm = getContext().getPackageManager();

        Intent tvActionIntent = new Intent(action);
        tvActionIntent.setPackage("com.android.tv.settings");
        tvActionIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            if (tvActionIntent.resolveActivity(pm) != null) {
                getContext().startActivity(tvActionIntent);
                return "com.android.tv.settings";
            }
        } catch (ActivityNotFoundException ignored) {
            // Fall through to generic action
        }

        Intent genericIntent = new Intent(action);
        genericIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            if (genericIntent.resolveActivity(pm) != null) {
                getContext().startActivity(genericIntent);
                return action;
            }
        } catch (ActivityNotFoundException ignored) {
            // Fall through to general Settings
        }

        if (Settings.ACTION_SETTINGS.equals(action)) {
            Intent tvPackageIntent = pm.getLaunchIntentForPackage("com.android.tv.settings");
            if (tvPackageIntent != null) {
                tvPackageIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(tvPackageIntent);
                return "com.android.tv.settings";
            }
        }

        Intent fallbackIntent = new Intent(Settings.ACTION_SETTINGS);
        fallbackIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(fallbackIntent);
        return "android.settings.SETTINGS";
    }

    private String launchTopLevelSystemSettings() {
        PackageManager pm = getContext().getPackageManager();
        int topLevelFlags = Intent.FLAG_ACTIVITY_NEW_TASK
            | Intent.FLAG_ACTIVITY_CLEAR_TASK
            | Intent.FLAG_ACTIVITY_CLEAR_TOP
            | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED;

        // 1. Explicit Android TV / Google TV root settings activity
        String[][] tvRoots = new String[][] {
            new String[] { "com.android.tv.settings", "com.android.tv.settings.MainSettings" },
            new String[] { "com.android.settings", "com.android.settings.Settings" },
        };
        for (String[] root : tvRoots) {
            try {
                Intent rootIntent = new Intent(Intent.ACTION_MAIN);
                rootIntent.setComponent(new ComponentName(root[0], root[1]));
                rootIntent.addFlags(topLevelFlags);
                if (rootIntent.resolveActivity(pm) != null) {
                    getContext().startActivity(rootIntent);
                    return root[0];
                }
            } catch (Throwable ignored) {
                // Try next root activity
            }
        }

        // 2. Package Leanback/standard launch intent for Android TV Settings
        String[] settingsPackages = new String[] { "com.android.tv.settings", "com.android.settings" };
        for (String pkg : settingsPackages) {
            try {
                Intent pkgIntent = pm.getLeanbackLaunchIntentForPackage(pkg);
                if (pkgIntent == null) {
                    pkgIntent = pm.getLaunchIntentForPackage(pkg);
                }
                if (pkgIntent != null) {
                    pkgIntent.addFlags(topLevelFlags);
                    getContext().startActivity(pkgIntent);
                    return pkg;
                }
            } catch (Throwable ignored) {
                // Try next package
            }
        }

        // 3. Settings.ACTION_SETTINGS scoped to com.android.tv.settings, then generic
        try {
            Intent tvActionIntent = new Intent(Settings.ACTION_SETTINGS);
            tvActionIntent.setPackage("com.android.tv.settings");
            tvActionIntent.addFlags(topLevelFlags);
            if (tvActionIntent.resolveActivity(pm) != null) {
                getContext().startActivity(tvActionIntent);
                return "com.android.tv.settings";
            }
        } catch (Throwable ignored) {
            // Fall through to generic Settings
        }

        Intent fallbackIntent = new Intent(Settings.ACTION_SETTINGS);
        fallbackIntent.addFlags(topLevelFlags);
        getContext().startActivity(fallbackIntent);
        return "android.settings.SETTINGS";
    }

    @PluginMethod
    public void setKeepScreenOn(PluginCall call) {
        final boolean keepOn = Boolean.TRUE.equals(call.getBoolean("keepOn", true));
        try {
            Context ctx = getContext();
            if (ctx != null) {
                SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                prefs.edit().putBoolean(KEY_PREVENT_STOCK_AMBIENT, keepOn).apply();
            }
        } catch (Throwable ignored) {
            // Best-effort SharedPreferences persistence
        }
        final Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> {
                try {
                    Window window = activity.getWindow();
                    if (window != null) {
                        if (keepOn) {
                            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        } else {
                            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        }
                    }
                } catch (Throwable ignored) {
                    // Best-effort flag update
                }
            });
        }
        call.resolve();
    }

    @PluginMethod
    public void openSystemSettings(PluginCall call) {
        try {
            String target = launchTopLevelSystemSettings();
            JSObject result = new JSObject();
            result.put("target", target);
            call.resolve(result);
        } catch (Exception ex) {
            call.reject("Unable to open system settings", ex);
        }
    }

    @PluginMethod
    public void openBluetoothSettings(PluginCall call) {
        try {
            String target = launchSettingsAction(Settings.ACTION_BLUETOOTH_SETTINGS);
            JSObject result = new JSObject();
            result.put("target", target);
            call.resolve(result);
        } catch (Exception ex) {
            call.reject("Unable to open Bluetooth settings", ex);
        }
    }

    @PluginMethod
    public void openWifiSettings(PluginCall call) {
        try {
            String target = launchSettingsAction(Settings.ACTION_WIFI_SETTINGS);
            JSObject result = new JSObject();
            result.put("target", target);
            call.resolve(result);
        } catch (Exception ex) {
            call.reject("Unable to open Wi-Fi settings", ex);
        }
    }

    @PluginMethod
    public void requestWifiPermission(PluginCall call) {
        if (hasFineLocationPermission()) {
            JSObject res = new JSObject();
            res.put("granted", true);
            call.resolve(res);
            return;
        }
        requestPermissionForAlias("wifiLocation", call, "wifiLocationPermsCallback");
    }

    @PermissionCallback
    private void wifiLocationPermsCallback(PluginCall call) {
        boolean granted = hasFineLocationPermission() ||
            getPermissionState("wifiLocation") == PermissionState.GRANTED;
        JSObject res = new JSObject();
        res.put("granted", granted);
        call.resolve(res);
    }

    private String cleanSsid(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        if (s.length() >= 2 && s.charAt(0) == '"' && s.charAt(s.length() - 1) == '"') {
            s = s.substring(1, s.length() - 1).trim();
        }
        if (s.isEmpty() || "<unknown ssid>".equalsIgnoreCase(s) || "0x".equalsIgnoreCase(s)) {
            return "";
        }
        return s;
    }

    private String mapRssiSignalLabel(int rssiDbm) {
        if (rssiDbm >= -55) return "Excellent";
        if (rssiDbm >= -67) return "Good";
        if (rssiDbm >= -78) return "Fair";
        return "Weak";
    }

    @PluginMethod
    public void getWifiStatus(PluginCall call) {
        try {
            WifiManager wifiManager = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            ConnectivityManager connManager = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            boolean hasLocation = hasFineLocationPermission();

            boolean wifiEnabled = false;
            if (wifiManager != null) {
                try {
                    wifiEnabled = wifiManager.isWifiEnabled();
                } catch (Throwable ignored) {
                    wifiEnabled = false;
                }
            }

            boolean connectedToWifi = false;
            WifiInfo activeWifiInfo = null;

            if (connManager != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    try {
                        Network activeNetwork = connManager.getActiveNetwork();
                        if (activeNetwork != null) {
                            NetworkCapabilities caps = connManager.getNetworkCapabilities(activeNetwork);
                            if (caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                                connectedToWifi = true;
                                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                                    Object tInfo = caps.getTransportInfo();
                                    if (tInfo instanceof WifiInfo) {
                                        activeWifiInfo = (WifiInfo) tInfo;
                                    }
                                }
                            }
                        }
                    } catch (Throwable ignored) {
                        // Fall back to WifiManager below
                    }
                } else {
                    try {
                        @SuppressWarnings("deprecation")
                        NetworkInfo netInfo = connManager.getActiveNetworkInfo();
                        if (netInfo != null && netInfo.isConnected() && netInfo.getType() == ConnectivityManager.TYPE_WIFI) {
                            connectedToWifi = true;
                        }
                    } catch (Throwable ignored) {
                        // Ignore legacy network check errors
                    }
                }
            }

            if (activeWifiInfo == null && wifiManager != null) {
                try {
                    @SuppressWarnings("deprecation")
                    WifiInfo legacyInfo = wifiManager.getConnectionInfo();
                    activeWifiInfo = legacyInfo;
                } catch (Throwable ignored) {
                    activeWifiInfo = null;
                }
            }

            String connectedSsid = activeWifiInfo != null ? cleanSsid(activeWifiInfo.getSSID()) : "";
            if (!connectedToWifi && activeWifiInfo != null && activeWifiInfo.getNetworkId() != -1 && !connectedSsid.isEmpty()) {
                connectedToWifi = true;
            }

            JSObject connectedObj = null;
            JSObject strongestObj = null;
            boolean permissionRequired = false;

            if (connectedToWifi) {
                if (connectedSsid.isEmpty() && !hasLocation) {
                    permissionRequired = true;
                }
                int rssi = activeWifiInfo != null ? activeWifiInfo.getRssi() : -60;
                if (rssi < -120 || rssi > 0) rssi = -60;
                connectedObj = new JSObject();
                connectedObj.put("ssid", !connectedSsid.isEmpty() ? connectedSsid : "Connected Wi-Fi");
                connectedObj.put("signalLabel", mapRssiSignalLabel(rssi));
                connectedObj.put("rssiDbm", rssi);
                connectedObj.put("secured", true);
                connectedObj.put("securityType", "WPA");
                if (activeWifiInfo != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP && activeWifiInfo.getFrequency() > 0) {
                        connectedObj.put("frequencyMhz", activeWifiInfo.getFrequency());
                    }
                    if (activeWifiInfo.getLinkSpeed() > 0) {
                        connectedObj.put("linkSpeedMbps", activeWifiInfo.getLinkSpeed());
                    }
                }
                InetAddress lanIp = resolveLocalLanIpv4();
                if (lanIp != null && lanIp.getHostAddress() != null) {
                    connectedObj.put("ipAddress", lanIp.getHostAddress());
                }
            } else if (wifiEnabled && wifiManager != null) {
                if (!hasLocation) {
                    permissionRequired = true;
                } else {
                    try {
                        List<ScanResult> scans = wifiManager.getScanResults();
                        ScanResult best = null;
                        if (scans != null) {
                            for (ScanResult sr : scans) {
                                if (sr == null) continue;
                                String srSsid = cleanSsid(sr.SSID);
                                if (srSsid.isEmpty()) continue;
                                if (best == null || sr.level > best.level) {
                                    best = sr;
                                }
                            }
                        }
                        if (best != null) {
                            String caps = best.capabilities != null ? best.capabilities.toUpperCase(Locale.US) : "";
                            String secType = "nopass";
                            if (caps.contains("WPA") || caps.contains("SAE") || caps.contains("PSK") || caps.contains("EAP")) {
                                secType = "WPA";
                            } else if (caps.contains("WEP")) {
                                secType = "WEP";
                            }
                            strongestObj = new JSObject();
                            strongestObj.put("ssid", cleanSsid(best.SSID));
                            strongestObj.put("signalLabel", mapRssiSignalLabel(best.level));
                            strongestObj.put("rssiDbm", best.level);
                            strongestObj.put("secured", !"nopass".equals(secType));
                            strongestObj.put("securityType", secType);
                            if (best.frequency > 0) {
                                strongestObj.put("frequencyMhz", best.frequency);
                            }
                        }
                    } catch (SecurityException ignored) {
                        permissionRequired = true;
                    } catch (Throwable ignored) {
                        // Ignore scan query issues
                    }
                }
            }

            JSObject res = new JSObject();
            res.put("supported", wifiManager != null);
            res.put("wifiEnabled", wifiEnabled);
            res.put("connected", connectedToWifi);
            res.put("permissionRequired", permissionRequired);
            res.put("network", connectedObj != null ? connectedObj : JSONObject.NULL);
            res.put("strongestAvailable", strongestObj != null ? strongestObj : JSONObject.NULL);
            call.resolve(res);
        } catch (Exception ex) {
            call.reject("Unable to read Wi-Fi status", ex);
        }
    }

    @PluginMethod
    public void requestBluetoothPermission(PluginCall call) {
        if (hasBluetoothConnectPermission()) {
            JSObject res = new JSObject();
            res.put("granted", true);
            call.resolve(res);
            return;
        }
        requestPermissionForAlias("bluetooth", call, "bluetoothPermsCallback");
    }

    @PermissionCallback
    private void bluetoothPermsCallback(PluginCall call) {
        boolean granted = hasBluetoothConnectPermission() ||
            getPermissionState("bluetooth") == PermissionState.GRANTED;
        JSObject res = new JSObject();
        res.put("granted", granted);
        call.resolve(res);
    }

    @PluginMethod
    public void getBluetoothDevices(PluginCall call) {
        try {
            BluetoothAdapter adapter = resolveBluetoothAdapter();
            if (adapter == null) {
                JSObject res = new JSObject();
                res.put("enabled", false);
                res.put("permissionRequired", false);
                res.put("devices", new JSArray());
                call.resolve(res);
                return;
            }

            if (!hasBluetoothConnectPermission()) {
                JSObject res = new JSObject();
                res.put("enabled", false);
                res.put("permissionRequired", true);
                res.put("devices", new JSArray());
                call.resolve(res);
                return;
            }

            boolean enabled = false;
            try {
                enabled = adapter.isEnabled();
            } catch (SecurityException ignored) {
                enabled = false;
            }

            Set<String> gattConnectedAddresses = new HashSet<>();
            try {
                BluetoothManager btManager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
                if (btManager != null) {
                    List<BluetoothDevice> gattDevs = btManager.getConnectedDevices(BluetoothProfile.GATT);
                    if (gattDevs != null) {
                        for (BluetoothDevice d : gattDevs) {
                            if (d.getAddress() != null) gattConnectedAddresses.add(d.getAddress());
                        }
                    }
                    List<BluetoothDevice> gattServerDevs = btManager.getConnectedDevices(BluetoothProfile.GATT_SERVER);
                    if (gattServerDevs != null) {
                        for (BluetoothDevice d : gattServerDevs) {
                            if (d.getAddress() != null) gattConnectedAddresses.add(d.getAddress());
                        }
                    }
                }
            } catch (Throwable ignored) {
                // Ignore profile check failures on restricted OEM builds
            }

            List<JSObject> items = new ArrayList<>();
            Set<BluetoothDevice> bonded = null;
            try {
                bonded = adapter.getBondedDevices();
            } catch (SecurityException ignored) {
                bonded = null;
            }

            if (bonded != null) {
                for (BluetoothDevice device : bonded) {
                    if (device == null) continue;
                    String addr = device.getAddress() != null ? device.getAddress() : "";
                    String name = null;
                    try {
                        name = device.getName();
                    } catch (SecurityException ignored) {
                        name = null;
                    }
                    if (name == null || name.trim().isEmpty()) {
                        name = !addr.isEmpty() ? addr : "Bluetooth Device";
                    }

                    String devType = "peripheral";
                    try {
                        BluetoothClass btClass = device.getBluetoothClass();
                        if (btClass != null) {
                            int major = btClass.getMajorDeviceClass();
                            if (major == BluetoothClass.Device.Major.AUDIO_VIDEO) {
                                devType = "audio";
                            } else if (major == BluetoothClass.Device.Major.PERIPHERAL) {
                                String lower = name.toLowerCase();
                                if (lower.contains("remote") || lower.contains("rc")) {
                                    devType = "remote";
                                } else if (lower.contains("controller") || lower.contains("gamepad") || lower.contains("dualsense") || lower.contains("xbox")) {
                                    devType = "gamepad";
                                }
                            }
                        }
                    } catch (Throwable ignored) {
                        // Keep default peripheral type
                    }

                    boolean isConnected = gattConnectedAddresses.contains(addr);
                    if (!isConnected) {
                        try {
                            Method m = device.getClass().getMethod("isConnected");
                            Object val = m.invoke(device);
                            if (val instanceof Boolean) {
                                isConnected = (Boolean) val;
                            }
                        } catch (Throwable ignored) {
                            // Hidden method blocked on some builds
                        }
                    }

                    int battery = -1;
                    try {
                        Method bm = device.getClass().getMethod("getBatteryLevel");
                        Object bVal = bm.invoke(device);
                        if (bVal instanceof Integer) {
                            int pct = (Integer) bVal;
                            if (pct >= 0 && pct <= 100) {
                                battery = pct;
                            }
                        }
                    } catch (Throwable ignored) {
                        // Battery level unavailable
                    }

                    JSObject entry = new JSObject();
                    entry.put("id", !addr.isEmpty() ? addr : name);
                    entry.put("name", name.trim());
                    entry.put("address", addr);
                    entry.put("type", devType);
                    entry.put("connected", isConnected);
                    if (battery >= 0) {
                        entry.put("battery", battery);
                    }
                    items.add(entry);
                }
            }

            Collections.sort(items, new Comparator<JSObject>() {
                @Override
                public int compare(JSObject a, JSObject b) {
                    boolean ca = a.optBoolean("connected", false);
                    boolean cb = b.optBoolean("connected", false);
                    if (ca != cb) return ca ? -1 : 1;
                    return a.optString("name", "").compareToIgnoreCase(b.optString("name", ""));
                }
            });

            JSArray jsonDevices = new JSArray();
            for (JSObject item : items) {
                jsonDevices.put(item);
            }

            JSObject res = new JSObject();
            res.put("enabled", enabled);
            res.put("permissionRequired", false);
            res.put("devices", jsonDevices);
            call.resolve(res);
        } catch (Exception ex) {
            call.reject("Unable to read Bluetooth devices", ex);
        }
    }

    @PluginMethod
    public void toggleBluetooth(PluginCall call) {
        boolean targetEnable = call.getBoolean("enable", true);
        BluetoothAdapter adapter = resolveBluetoothAdapter();
        if (adapter == null) {
            JSObject res = new JSObject();
            res.put("changed", false);
            res.put("openedSettings", false);
            res.put("enabled", false);
            call.resolve(res);
            return;
        }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU && hasBluetoothConnectPermission()) {
            try {
                @SuppressWarnings("deprecation")
                boolean ok = targetEnable ? adapter.enable() : adapter.disable();
                if (ok) {
                    JSObject res = new JSObject();
                    res.put("changed", true);
                    res.put("openedSettings", false);
                    res.put("enabled", targetEnable);
                    call.resolve(res);
                    return;
                }
            } catch (Throwable ignored) {
                // Fall back to opening TV Bluetooth settings
            }
        }

        try {
            launchSettingsAction(Settings.ACTION_BLUETOOTH_SETTINGS);
            JSObject res = new JSObject();
            res.put("changed", false);
            res.put("openedSettings", true);
            res.put("enabled", adapter.isEnabled());
            call.resolve(res);
        } catch (Exception ex) {
            call.reject("Unable to open Bluetooth settings", ex);
        }
    }

    private String mapTvInputType(int type) {
        switch (type) {
            case TvInputInfo.TYPE_HDMI:
                return "hdmi";
            case TvInputInfo.TYPE_TUNER:
                return "tuner";
            case TvInputInfo.TYPE_COMPOSITE:
                return "composite";
            case TvInputInfo.TYPE_COMPONENT:
                return "component";
            case TvInputInfo.TYPE_DISPLAY_PORT:
                return "displayport";
            default:
                return "other";
        }
    }

    private String defaultTvInputLabel(int type) {
        switch (type) {
            case TvInputInfo.TYPE_HDMI:
                return "HDMI";
            case TvInputInfo.TYPE_TUNER:
                return "Live TV";
            case TvInputInfo.TYPE_COMPOSITE:
                return "Composite (AV)";
            case TvInputInfo.TYPE_COMPONENT:
                return "Component";
            case TvInputInfo.TYPE_DISPLAY_PORT:
                return "DisplayPort";
            case TvInputInfo.TYPE_DVI:
                return "DVI";
            case TvInputInfo.TYPE_VGA:
                return "VGA";
            case TvInputInfo.TYPE_SCART:
                return "SCART";
            default:
                return "TV Input";
        }
    }

    @PluginMethod
    public void getTvInputs(PluginCall call) {
        try {
            TvInputManager tvManager = (TvInputManager) getContext().getSystemService(Context.TV_INPUT_SERVICE);
            if (tvManager == null) {
                JSObject res = new JSObject();
                res.put("supported", false);
                res.put("inputs", new JSArray());
                call.resolve(res);
                return;
            }

            List<TvInputInfo> rawList = tvManager.getTvInputList();
            List<JSObject> items = new ArrayList<>();
            if (rawList != null) {
                for (TvInputInfo info : rawList) {
                    if (info == null) continue;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                        try {
                            if (info.isHidden(getContext())) continue;
                        } catch (Throwable ignored) {
                            // Keep visible if hidden check fails
                        }
                    }

                    String id = info.getId();
                    if (id == null || id.trim().isEmpty()) continue;

                    String baseLabel = "";
                    try {
                        CharSequence cs = info.loadLabel(getContext());
                        if (cs != null) baseLabel = cs.toString().trim();
                    } catch (Throwable ignored) {
                        baseLabel = "";
                    }

                    String customLabel = "";
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                        try {
                            CharSequence cs = info.loadCustomLabel(getContext());
                            if (cs != null) customLabel = cs.toString().trim();
                        } catch (Throwable ignored) {
                            customLabel = "";
                        }
                    }

                    String name = !customLabel.isEmpty()
                        ? customLabel
                        : (!baseLabel.isEmpty() ? baseLabel : defaultTvInputLabel(info.getType()));

                    String cecName = "";
                    try {
                        Method hdmiMethod = info.getClass().getMethod("getHdmiDeviceInfo");
                        Object hdmiInfo = hdmiMethod.invoke(info);
                        if (hdmiInfo != null) {
                            Method displayNameMethod = hdmiInfo.getClass().getMethod("getDisplayName");
                            Object displayNameObj = displayNameMethod.invoke(hdmiInfo);
                            if (displayNameObj != null) {
                                cecName = displayNameObj.toString().trim();
                            }
                        }
                    } catch (Throwable ignored) {
                        cecName = "";
                    }

                    int stateCode = TvInputManager.INPUT_STATE_DISCONNECTED;
                    try {
                        stateCode = tvManager.getInputState(id);
                    } catch (Throwable ignored) {
                        stateCode = TvInputManager.INPUT_STATE_DISCONNECTED;
                    }

                    String stateStr = "disconnected";
                    String stateLabel = "No signal";
                    if (stateCode == TvInputManager.INPUT_STATE_CONNECTED) {
                        stateStr = "connected";
                        stateLabel = "Connected";
                    } else if (stateCode == TvInputManager.INPUT_STATE_CONNECTED_STANDBY) {
                        stateStr = "standby";
                        stateLabel = "Standby";
                    }

                    String detail = stateLabel;
                    if (!cecName.isEmpty() && !cecName.equalsIgnoreCase(name)) {
                        detail = cecName + " · " + stateLabel;
                    } else if (!customLabel.isEmpty() && !baseLabel.isEmpty() && !customLabel.equalsIgnoreCase(baseLabel)) {
                        detail = baseLabel + " · " + stateLabel;
                    } else if (!info.isPassthroughInput() && info.getType() == TvInputInfo.TYPE_TUNER) {
                        detail = "Channels";
                    }

                    String pkgName = "";
                    if (info.getServiceInfo() != null && info.getServiceInfo().packageName != null) {
                        pkgName = info.getServiceInfo().packageName;
                    }

                    JSObject entry = new JSObject();
                    entry.put("id", id);
                    entry.put("name", name);
                    entry.put("detail", detail);
                    entry.put("type", mapTvInputType(info.getType()));
                    entry.put("state", stateStr);
                    entry.put("isPassthrough", info.isPassthroughInput());
                    entry.put("packageName", pkgName);
                    items.add(entry);
                }
            }

            Collections.sort(items, new Comparator<JSObject>() {
                @Override
                public int compare(JSObject a, JSObject b) {
                    boolean pa = a.optBoolean("isPassthrough", false);
                    boolean pb = b.optBoolean("isPassthrough", false);
                    if (pa != pb) return pa ? -1 : 1;
                    boolean ca = "connected".equals(a.optString("state"));
                    boolean cb = "connected".equals(b.optString("state"));
                    if (ca != cb) return ca ? -1 : 1;
                    return a.optString("name", "").compareToIgnoreCase(b.optString("name", ""));
                }
            });

            JSArray arr = new JSArray();
            for (JSObject item : items) {
                arr.put(item);
            }

            JSObject res = new JSObject();
            res.put("supported", true);
            res.put("inputs", arr);
            call.resolve(res);
        } catch (Exception ex) {
            call.reject("Unable to read TV inputs", ex);
        }
    }

    @PluginMethod
    public void switchTvInput(PluginCall call) {
        String inputId = call.getString("inputId", "");
        if (inputId == null || inputId.trim().isEmpty()) {
            call.reject("inputId is required");
            return;
        }

        PackageManager pm = getContext().getPackageManager();
        TvInputManager tvManager = (TvInputManager) getContext().getSystemService(Context.TV_INPUT_SERVICE);
        TvInputInfo matched = null;
        if (tvManager != null && tvManager.getTvInputList() != null) {
            for (TvInputInfo info : tvManager.getTvInputList()) {
                if (info != null && inputId.equals(info.getId())) {
                    matched = info;
                    break;
                }
            }
        }

        // 1. Direct passthrough input switch (HDMI, Composite, Component, VGA, DisplayPort)
        if (matched == null || matched.isPassthroughInput()) {
            try {
                Uri passthroughUri = TvContract.buildChannelUriForPassthroughInput(inputId);
                Intent viewIntent = new Intent(Intent.ACTION_VIEW, passthroughUri);
                viewIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (viewIntent.resolveActivity(pm) != null) {
                    getContext().startActivity(viewIntent);
                    JSObject res = new JSObject();
                    res.put("switched", true);
                    res.put("method", "passthrough-uri");
                    call.resolve(res);
                    return;
                }
            } catch (Throwable ignored) {
                // Try explicit TV player / channels fallback
            }
        }

        // 2. Live Channels / Tuner input via TvContract.Channels.CONTENT_URI
        if (matched != null && matched.getType() == TvInputInfo.TYPE_TUNER) {
            try {
                Intent liveIntent = new Intent(Intent.ACTION_VIEW, TvContract.Channels.CONTENT_URI);
                liveIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (liveIntent.resolveActivity(pm) != null) {
                    getContext().startActivity(liveIntent);
                    JSObject res = new JSObject();
                    res.put("switched", true);
                    res.put("method", "channels-uri");
                    call.resolve(res);
                    return;
                }
            } catch (Throwable ignored) {
                // Try service setup or package launch
            }
        }

        // 3. Input service setup intent or hosting package Leanback launch
        if (matched != null) {
            try {
                Intent setupIntent = matched.createSetupIntent();
                if (setupIntent != null) {
                    setupIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    if (setupIntent.resolveActivity(pm) != null) {
                        getContext().startActivity(setupIntent);
                        JSObject res = new JSObject();
                        res.put("switched", true);
                        res.put("method", "setup-intent");
                        call.resolve(res);
                        return;
                    }
                }
            } catch (Throwable ignored) {
                // Fall back to package launch
            }

            if (matched.getServiceInfo() != null && matched.getServiceInfo().packageName != null) {
                String pkg = matched.getServiceInfo().packageName;
                if (!pkg.equals("com.android.tv.inputs") && !pkg.equals(getContext().getPackageName())) {
                    Intent pkgIntent = pm.getLeanbackLaunchIntentForPackage(pkg);
                    if (pkgIntent == null) {
                        pkgIntent = pm.getLaunchIntentForPackage(pkg);
                    }
                    if (pkgIntent != null) {
                        pkgIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        try {
                            getContext().startActivity(pkgIntent);
                            JSObject res = new JSObject();
                            res.put("switched", true);
                            res.put("method", "package-launch");
                            call.resolve(res);
                            return;
                        } catch (Throwable ignored) {
                            // Fall through
                        }
                    }
                }
            }
        }

        JSObject res = new JSObject();
        res.put("switched", false);
        res.put("method", "unavailable");
        call.resolve(res);
    }

    @PluginMethod
    public void openTvInputSettings(PluginCall call) {
        PackageManager pm = getContext().getPackageManager();
        String[][] knownActivities = new String[][] {
            new String[] { "com.android.tv.settings", "com.android.tv.settings.inputs.InputsActivity" },
            new String[] { "com.android.tv.settings", "com.android.tv.settings.device.inputs.InputsActivity" },
        };
        for (String[] pair : knownActivities) {
            try {
                Intent intent = new Intent();
                intent.setComponent(new ComponentName(pair[0], pair[1]));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (intent.resolveActivity(pm) != null) {
                    getContext().startActivity(intent);
                    JSObject res = new JSObject();
                    res.put("target", pair[1]);
                    call.resolve(res);
                    return;
                }
            } catch (Throwable ignored) {
                // Try next known activity
            }
        }

        try {
            String target = launchSettingsAction(Settings.ACTION_DISPLAY_SETTINGS);
            JSObject res = new JSObject();
            res.put("target", target);
            call.resolve(res);
        } catch (Exception ex) {
            call.reject("Unable to open TV input settings", ex);
        }
    }

    @PluginMethod
    public void showSoftInput(PluginCall call) {
        if (getBridge() == null || getBridge().getWebView() == null) {
            call.resolve();
            return;
        }
        final View webView = getBridge().getWebView();
        webView.post(() -> {
            try {
                if (!webView.hasFocus()) {
                    webView.setFocusableInTouchMode(true);
                    webView.requestFocus();
                }

                InputMethodManager imm = (InputMethodManager) getContext().getSystemService(Context.INPUT_METHOD_SERVICE);
                if (imm != null) {
                    imm.showSoftInput(webView, InputMethodManager.SHOW_FORCED);
                    webView.postDelayed(() -> {
                        try {
                            if (!webView.hasFocus()) {
                                webView.requestFocus();
                            }
                            imm.showSoftInput(webView, InputMethodManager.SHOW_IMPLICIT);
                        } catch (Throwable ignored) {
                            // Ignore delayed OEM IME quirks
                        }
                    }, 80L);
                }
            } catch (Throwable ignored) {
                // Ignore OEM IME quirks
            }
            call.resolve();
        });
    }

    private final Object qrLock = new Object();
    private ServerSocket qrServerSocket = null;
    private Thread qrServerThread = null;
    private WifiManager.WifiLock qrWifiLock = null;
    private final AtomicInteger qrUploadCount = new AtomicInteger(0);
    private final AtomicLong qrUploadSeq = new AtomicLong(0L);
    private final SecureRandom qrSecureRandom = new SecureRandom();
    private final Object qrManageStateLock = new Object();
    private String qrManageStateJson = "{}";
    private long qrManageAckSeq = 0L;
    private final AtomicLong qrManageNextBatchSeq = new AtomicLong(0L);

    @Override
    protected void handleOnDestroy() {
        stopQrPasteInternal();
        cleanupStaleQrUploads(0L);
        cleanupQrManageThumbs();
        super.handleOnDestroy();
    }

    private void acquireQrWifiLock() {
        try {
            WifiManager wm = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm == null) return;
            synchronized (qrLock) {
                if (qrWifiLock == null) {
                    qrWifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "AmbientTV:QrLocalServer");
                    qrWifiLock.setReferenceCounted(false);
                }
                if (!qrWifiLock.isHeld()) {
                    qrWifiLock.acquire();
                }
            }
        } catch (Throwable ignored) {
            // Ignore WifiLock errors on restricted devices
        }
    }

    private void releaseQrWifiLock() {
        try {
            synchronized (qrLock) {
                if (qrWifiLock != null && qrWifiLock.isHeld()) {
                    qrWifiLock.release();
                }
            }
        } catch (Throwable ignored) {
            // Ignore WifiLock release errors
        }
    }

    private void stopQrPasteInternal() {
        ServerSocket toClose;
        Thread threadToStop;
        synchronized (qrLock) {
            toClose = qrServerSocket;
            threadToStop = qrServerThread;
            qrServerSocket = null;
            qrServerThread = null;
            qrUploadCount.set(0);
        }
        releaseQrWifiLock();
        synchronized (qrManageStateLock) {
            qrManageStateJson = "{}";
            qrManageAckSeq = 0L;
            qrManageStateLock.notifyAll();
        }
        cleanupQrManageThumbs();
        if (toClose != null) {
            try {
                toClose.close();
            } catch (Throwable ignored) {
                // Ignore close failure
            }
        }
        if (threadToStop != null) {
            threadToStop.interrupt();
        }
    }

    private String generateQrToken() {
        byte[] bytes = new byte[24];
        qrSecureRandom.nextBytes(bytes);
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b & 0xff));
        }
        return sb.toString();
    }

    private InetAddress pickLanIpv4FromLinkProperties(LinkProperties lp) {
        if (lp == null) return null;
        InetAddress nonSiteLocal = null;
        for (LinkAddress la : lp.getLinkAddresses()) {
            if (la == null) continue;
            InetAddress addr = la.getAddress();
            if (!(addr instanceof Inet4Address)) continue;
            if (addr.isLoopbackAddress() || addr.isLinkLocalAddress() || addr.isMulticastAddress()) continue;
            if (addr.isSiteLocalAddress()) {
                return addr;
            }
            if (nonSiteLocal == null) {
                nonSiteLocal = addr;
            }
        }
        return nonSiteLocal;
    }

    private InetAddress resolveLocalLanIpv4() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Network active = cm.getActiveNetwork();
                if (active != null) {
                    NetworkCapabilities caps = cm.getNetworkCapabilities(active);
                    if (caps != null
                        && !caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
                        && (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                            || caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))) {
                        InetAddress activeAddr = pickLanIpv4FromLinkProperties(cm.getLinkProperties(active));
                        if (activeAddr != null) return activeAddr;
                    }
                }
                Network[] allNetworks = cm.getAllNetworks();
                if (allNetworks != null) {
                    InetAddress wifiCandidate = null;
                    for (Network net : allNetworks) {
                        if (net == null) continue;
                        NetworkCapabilities caps = cm.getNetworkCapabilities(net);
                        if (caps == null || caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) continue;
                        if (caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) {
                            InetAddress ethAddr = pickLanIpv4FromLinkProperties(cm.getLinkProperties(net));
                            if (ethAddr != null) return ethAddr;
                        } else if (caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) && wifiCandidate == null) {
                            wifiCandidate = pickLanIpv4FromLinkProperties(cm.getLinkProperties(net));
                        }
                    }
                    if (wifiCandidate != null) return wifiCandidate;
                }
            }
        } catch (Throwable ignored) {
            // Fall back to interface enumeration
        }

        InetAddress preferredLan = null;
        InetAddress fallback = null;
        try {
            Enumeration<NetworkInterface> interfaces = NetworkInterface.getNetworkInterfaces();
            if (interfaces != null) {
                while (interfaces.hasMoreElements()) {
                    NetworkInterface nif = interfaces.nextElement();
                    if (nif == null || !nif.isUp() || nif.isLoopback() || nif.isVirtual()) continue;
                    String nifName = nif.getName() != null ? nif.getName().toLowerCase(Locale.US) : "";
                    if (nifName.startsWith("tun") || nifName.startsWith("tap") || nifName.startsWith("ppp")
                        || nifName.startsWith("wg") || nifName.startsWith("p2p") || nifName.startsWith("rmnet")
                        || nifName.startsWith("ccmni") || nifName.startsWith("dummy") || nifName.startsWith("docker")
                        || nifName.startsWith("veth") || nifName.startsWith("sit")) {
                        continue;
                    }
                    boolean isLanName = nifName.startsWith("wlan") || nifName.startsWith("eth")
                        || nifName.startsWith("en") || nifName.startsWith("wl");
                    Enumeration<InetAddress> addrs = nif.getInetAddresses();
                    while (addrs.hasMoreElements()) {
                        InetAddress addr = addrs.nextElement();
                        if (!(addr instanceof Inet4Address)) continue;
                        if (addr.isLoopbackAddress() || addr.isLinkLocalAddress() || addr.isMulticastAddress()) continue;
                        if (isLanName && addr.isSiteLocalAddress()) {
                            return addr;
                        }
                        if (isLanName && preferredLan == null) {
                            preferredLan = addr;
                        } else if (addr.isSiteLocalAddress() && fallback == null) {
                            fallback = addr;
                        } else if (fallback == null) {
                            fallback = addr;
                        }
                    }
                }
            }
        } catch (Throwable ignored) {
            // Try WifiManager fallback below
        }
        if (preferredLan != null) return preferredLan;
        if (fallback != null) return fallback;

        try {
            WifiManager wm = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (wm != null && wm.getConnectionInfo() != null) {
                int ipInt = wm.getConnectionInfo().getIpAddress();
                if (ipInt != 0) {
                    byte[] ipBytes = new byte[] {
                        (byte) (ipInt & 0xff),
                        (byte) ((ipInt >> 8) & 0xff),
                        (byte) ((ipInt >> 16) & 0xff),
                        (byte) ((ipInt >> 24) & 0xff)
                    };
                    InetAddress wifiIp = InetAddress.getByAddress(ipBytes);
                    if (!wifiIp.isLoopbackAddress() && !wifiIp.isLinkLocalAddress()) {
                        return wifiIp;
                    }
                }
            }
        } catch (Throwable ignored) {
            // Ignore
        }
        return null;
    }

    private static String escapeHtmlText(String input) {
        if (input == null) return "";
        StringBuilder out = new StringBuilder(input.length() + 16);
        for (int i = 0; i < input.length(); i++) {
            char c = input.charAt(i);
            switch (c) {
                case '&': out.append("&amp;"); break;
                case '<': out.append("&lt;"); break;
                case '>': out.append("&gt;"); break;
                case '"': out.append("&quot;"); break;
                case '\\'': out.append("&#39;"); break;
                default:
                    if (c >= 32 && c != 127) out.append(c);
                    break;
            }
        }
        return out.toString();
    }

    private static String sanitizeUploadMetaText(String raw, int maxLen) {
        if (raw == null || raw.trim().isEmpty()) return "";
        StringBuilder clean = new StringBuilder();
        boolean prevSpace = true;
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            if (c == 9 || c == 10 || c == 13 || c == ' ') {
                if (!prevSpace) {
                    clean.append(' ');
                    prevSpace = true;
                }
            } else if (c >= 32 && c != 127) {
                clean.append(c);
                prevSpace = false;
            }
            if (clean.length() >= maxLen) break;
        }
        String out = clean.toString().trim();
        if (out.length() > maxLen) {
            out = out.substring(0, maxLen).trim();
        }
        return out;
    }

    private String buildQrMobilePageHtml(String label, String token, boolean includeBackdropMeta) {
        String safeLabel = escapeHtmlText(label);
        String safePath = "/p/" + escapeHtmlText(token);
        String extraFieldsHtml = includeBackdropMeta
            ? "<div class=\\"fields\\">"
              + "<input id=\\"mt\\" class=\\"field\\" type=\\"text\\" maxlength=\\"80\\" placeholder=\\"Title (optional)\\" aria-label=\\"Title\\">"
              + "<input id=\\"ma\\" class=\\"field\\" type=\\"text\\" maxlength=\\"64\\" placeholder=\\"Author (optional)\\" aria-label=\\"Author\\">"
              + "<input id=\\"mb\\" class=\\"field\\" type=\\"text\\" maxlength=\\"48\\" placeholder=\\"Album (optional, e.g. Autumn)\\" aria-label=\\"Album\\">"
              + "</div>"
            : "";
        return "<!doctype html><html lang=\\"en\\"><head>"
            + "<meta charset=\\"utf-8\\">"
            + "<meta name=\\"viewport\\" content=\\"width=device-width,initial-scale=1\\">"
            + "<title>Send URL to TV</title>"
            + "<style>"
            + "body{margin:0;padding:20px;background:#07080A;color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;}"
            + ".card{max-width:460px;margin:0 auto;background:#111520;border:1px solid rgba(255,255,255,.16);border-radius:20px;padding:20px;box-sizing:border-box;}"
            + "h1{margin:0 0 6px;font-size:20px;font-weight:600;}"
            + "p{margin:0 0 14px;font-size:14px;line-height:1.45;color:rgba(248,250,252,.72);}"
            + "textarea{width:100%;min-height:108px;box-sizing:border-box;border-radius:12px;border:1px solid rgba(255,255,255,.22);background:#07080A;color:#fff;padding:12px;font-size:15px;resize:vertical;}"
            + ".fields{display:flex;flex-direction:column;gap:8px;margin-top:10px;}"
            + ".field{width:100%;min-height:42px;box-sizing:border-box;border-radius:10px;border:1px solid rgba(255,255,255,.18);background:#07080A;color:#fff;padding:10px 12px;font-size:14px;}"
            + ".row{display:flex;gap:10px;margin-top:12px;flex-wrap:wrap;}"
            + "button{flex:1;min-height:46px;border-radius:12px;border:none;font-size:15px;font-weight:600;cursor:pointer;padding:10px 14px;}"
            + ".secondary{background:rgba(255,255,255,.1);color:#fff;border:1px solid rgba(255,255,255,.18);}"
            + ".primary{background:#fff;color:#07080A;}"
            + ".status{margin-top:12px;font-size:13px;min-height:20px;color:#93C5FD;}"
            + ".err{color:#FCD34D;}.ok{color:#6EE7B7;}"
            + "</style></head><body>"
            + "<div class=\\"card\\">"
            + "<h1>Send to Ambient TV</h1>"
            + "<p>Paste the <strong>" + safeLabel + "</strong> below and tap Send to fill it on your TV.</p>"
            + "<form id=\\"f\\">"
            + "<textarea id=\\"u\\" placeholder=\\"https://...\\" autocapitalize=\\"off\\" autocomplete=\\"off\\" spellcheck=\\"false\\" required></textarea>"
            + extraFieldsHtml
            + "<div class=\\"row\\">"
            + "<button type=\\"button\\" id=\\"pb\\" class=\\"secondary\\">Paste Clipboard</button>"
            + "<button type=\\"submit\\" id=\\"sb\\" class=\\"primary\\">Send to TV</button>"
            + "</div>"
            + "<div id=\\"st\\" class=\\"status\\"></div>"
            + "</form></div>"
            + "<script>"
            + "var u=document.getElementById('u'),mt=document.getElementById('mt'),ma=document.getElementById('ma'),mb=document.getElementById('mb'),st=document.getElementById('st'),pb=document.getElementById('pb'),sb=document.getElementById('sb');"
            + "function msg(t,c){st.className='status '+(c||'');st.textContent=t;}"
            + "pb.addEventListener('click',function(){"
            + "if(!navigator.clipboard||!navigator.clipboard.readText){msg('Tap the box above and choose Paste.','err');u.focus();return;}"
            + "navigator.clipboard.readText().then(function(txt){if(txt){u.value=txt.trim();msg('Pasted from clipboard.');}else{msg('Clipboard is empty.','err');}})"
            + ".catch(function(){msg('Tap inside the box above and choose Paste.','err');u.focus();});"
            + "});"
            + "document.getElementById('f').addEventListener('submit',function(e){"
            + "e.preventDefault();var val=(u.value||'').trim(),low=val.toLowerCase();"
            + "if((low.indexOf('https://')!==0&&low.indexOf('http://')!==0)||val.length<10||val.indexOf(' ')!==-1){msg('Enter a valid http:// or https:// URL.','err');return;}"
            + "sb.disabled=true;msg('Sending to TV...');"
            + "var bodyObj={url:val};if(mt)bodyObj.title=(mt.value||'').trim();if(ma)bodyObj.author=(ma.value||'').trim();if(mb)bodyObj.album=(mb.value||'').trim();"
            + "fetch('" + safePath + "',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(bodyObj)})"
            + ".then(function(r){return r.json().catch(function(){return{};}).then(function(d){return{ok:r.ok,status:r.status,d:d};});})"
            + ".then(function(res){sb.disabled=false;if(res.ok&&res.d&&res.d.ok){msg('Sent! Filled on your TV — you can send another URL or close this page.','ok');}"
            + "else if(res.status===403||res.status===404||res.status===410){msg('TV QR dialog was closed. Open QR on TV again if needed.','err');}"
            + "else{msg((res.d&&res.d.error)||'Could not send URL.','err');}})"
            + ".catch(function(){sb.disabled=false;msg('Connection lost or TV dialog closed. Check that you are on the same Wi-Fi.','err');});"
            + "});"
            + "</script></body></html>";
    }

    private void writeHttpResponse(OutputStream out, int code, String statusText, String contentType, String body) throws Exception {
        byte[] bodyBytes = body.getBytes(StandardCharsets.UTF_8);
        writeHttpBytesResponse(out, code, statusText, contentType, bodyBytes);
    }

    private void writeHttpBytesResponse(OutputStream out, int code, String statusText, String contentType, byte[] bodyBytes) throws Exception {
        String headers = "HTTP/1.1 " + code + " " + statusText + "\\r\\n"
            + "Content-Type: " + contentType + "\\r\\n"
            + "Content-Length: " + bodyBytes.length + "\\r\\n"
            + "Cache-Control: no-store\\r\\n"
            + "Connection: close\\r\\n\\r\\n";
        out.write(headers.getBytes(StandardCharsets.US_ASCII));
        out.write(bodyBytes);
        out.flush();
    }

    private void handleQrSocketClient(Socket client, ServerSocket expectedSocket, String expectedToken, String label, boolean includeBackdropMeta) {
        try {
            client.setSoTimeout(30000);
            InputStream rawIn = new BufferedInputStream(client.getInputStream());
            OutputStream out = client.getOutputStream();

            ByteArrayOutputStream headerBuf = new ByteArrayOutputStream();
            int b;
            int headerLimit = 8192;
            boolean headersEnded = false;
            while (headerBuf.size() < headerLimit && (b = rawIn.read()) != -1) {
                headerBuf.write(b);
                int sz = headerBuf.size();
                byte[] arr = headerBuf.toByteArray();
                if (sz >= 4 && arr[sz - 4] == '\\r' && arr[sz - 3] == '\\n' && arr[sz - 2] == '\\r' && arr[sz - 1] == '\\n') {
                    headersEnded = true;
                    break;
                }
            }
            if (!headersEnded) {
                writeHttpResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Malformed request");
                return;
            }

            String headerText = new String(headerBuf.toByteArray(), StandardCharsets.ISO_8859_1);
            String[] lines = headerText.split("\\r\\n");
            if (lines.length == 0) {
                writeHttpResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Bad request");
                return;
            }
            String[] reqParts = lines[0].split(" ");
            if (reqParts.length < 2) {
                writeHttpResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Bad request line");
                return;
            }
            String method = reqParts[0].toUpperCase(Locale.US);
            String rawPath = reqParts[1];
            int qIdx = rawPath.indexOf('?');
            String path = qIdx >= 0 ? rawPath.substring(0, qIdx) : rawPath;

            String expectedPath = "/p/" + expectedToken;
            if (!expectedPath.equals(path)) {
                writeHttpResponse(out, 403, "Forbidden", "text/plain; charset=utf-8", "Invalid or expired QR session.");
                return;
            }

            if ("GET".equals(method)) {
                synchronized (qrLock) {
                    if (qrServerSocket != expectedSocket) {
                        writeHttpResponse(out, 410, "Gone", "text/plain; charset=utf-8", "TV QR dialog was closed.");
                        return;
                    }
                }
                writeHttpResponse(out, 200, "OK", "text/html; charset=utf-8", buildQrMobilePageHtml(label, expectedToken, includeBackdropMeta));
                return;
            }

            if (!"POST".equals(method)) {
                writeHttpResponse(out, 405, "Method Not Allowed", "text/plain; charset=utf-8", "Method not allowed");
                return;
            }

            int contentLength = 0;
            String contentType = "";
            String expectHeader = "";
            for (int i = 1; i < lines.length; i++) {
                int colon = lines[i].indexOf(':');
                if (colon <= 0) continue;
                String hName = lines[i].substring(0, colon).trim().toLowerCase(Locale.US);
                String hVal = lines[i].substring(colon + 1).trim();
                if ("content-length".equals(hName)) {
                    try {
                        contentLength = Integer.parseInt(hVal);
                    } catch (NumberFormatException ignored) {
                        contentLength = -1;
                    }
                } else if ("content-type".equals(hName)) {
                    contentType = hVal.toLowerCase(Locale.US);
                } else if ("expect".equals(hName)) {
                    expectHeader = hVal;
                }
            }

            if ("100-continue".equalsIgnoreCase(expectHeader)) {
                out.write("HTTP/1.1 100 Continue\\r\\n\\r\\n".getBytes(StandardCharsets.US_ASCII));
                out.flush();
            }

            if (contentLength <= 0 || contentLength > 8192) {
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"Invalid payload size.\\"}");
                return;
            }

            byte[] bodyBytes = new byte[contentLength];
            int readTotal = 0;
            while (readTotal < contentLength) {
                int r = rawIn.read(bodyBytes, readTotal, contentLength - readTotal);
                if (r == -1) break;
                readTotal += r;
            }
            String bodyStr = new String(bodyBytes, 0, readTotal, StandardCharsets.UTF_8);

            String submittedUrl = "";
            String submittedTitle = "";
            String submittedAuthor = "";
            String submittedAlbum = "";
            if (contentType.contains("application/json")) {
                try {
                    JSONObject obj = new JSONObject(bodyStr);
                    submittedUrl = obj.optString("url", "");
                    if (includeBackdropMeta) {
                        submittedTitle = obj.optString("title", "");
                        submittedAuthor = obj.optString("author", "");
                        submittedAlbum = obj.optString("album", "");
                    }
                } catch (Throwable ignored) {
                    submittedUrl = "";
                }
            } else {
                for (String pair : bodyStr.split("&")) {
                    int eq = pair.indexOf('=');
                    if (eq <= 0) continue;
                    String k = pair.substring(0, eq);
                    String v = URLDecoder.decode(pair.substring(eq + 1), "UTF-8");
                    if ("url".equals(k)) {
                        submittedUrl = v;
                    } else if (includeBackdropMeta && "title".equals(k)) {
                        submittedTitle = v;
                    } else if (includeBackdropMeta && "author".equals(k)) {
                        submittedAuthor = v;
                    } else if (includeBackdropMeta && "album".equals(k)) {
                        submittedAlbum = v;
                    }
                }
            }

            submittedUrl = submittedUrl != null ? submittedUrl.trim() : "";
            boolean validScheme = submittedUrl.toLowerCase(Locale.US).startsWith("https://")
                || submittedUrl.toLowerCase(Locale.US).startsWith("http://");
            boolean hasControl = false;
            for (int i = 0; i < submittedUrl.length(); i++) {
                if (submittedUrl.charAt(i) < 32 || submittedUrl.charAt(i) == 127) {
                    hasControl = true;
                    break;
                }
            }

            if (!validScheme || hasControl || submittedUrl.length() > 2048 || submittedUrl.contains(" ")) {
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"Enter a valid http:// or https:// URL without spaces.\\"}");
                return;
            }

            synchronized (qrLock) {
                if (qrServerSocket != expectedSocket) {
                    writeHttpResponse(out, 410, "Gone", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"TV QR dialog was closed.\\"}");
                    return;
                }
            }

            writeHttpResponse(out, 200, "OK", "application/json; charset=utf-8", "{\\"ok\\":true}");

            final String finalUrl = submittedUrl;
            JSObject eventData = new JSObject();
            eventData.put("token", expectedToken);
            eventData.put("url", finalUrl);
            if (includeBackdropMeta) {
                eventData.put("title", sanitizeUploadMetaText(submittedTitle, 80));
                eventData.put("author", sanitizeUploadMetaText(submittedAuthor, 64));
                eventData.put("album", sanitizeUploadMetaText(submittedAlbum, 48));
            }
            notifyListeners("qrPasteReceived", eventData);
        } catch (Throwable ignored) {
            // Client timed out or disconnected
        } finally {
            try {
                client.close();
            } catch (Throwable ignored) {
                // Ignore
            }
        }
    }

    @PluginMethod
    public void startQrPasteSession(PluginCall call) {
        stopQrPasteInternal();

        String rawLabel = call.getString("fieldLabel", "URL");
        final String cleanLabel = (rawLabel == null || rawLabel.trim().isEmpty())
            ? "URL"
            : rawLabel.trim().substring(0, Math.min(rawLabel.trim().length(), 48));
        final boolean includeBackdropMeta = Boolean.TRUE.equals(call.getBoolean("includeBackdropMeta", false));

        InetAddress lanAddr = resolveLocalLanIpv4();
        if (lanAddr == null) {
            call.reject("No active Wi-Fi or Ethernet IPv4 address found.");
            return;
        }

        try {
            final ServerSocket server = new ServerSocket(0, 32);
            server.setReuseAddress(true);
            server.setSoTimeout(1500);
            final String token = generateQrToken();
            final int port = server.getLocalPort();
            final String hostIp = lanAddr.getHostAddress();
            final String sessionUrl = "http://" + hostIp + ":" + port + "/p/" + token;

            Thread worker = new Thread(() -> {
                while (!Thread.currentThread().isInterrupted() && !server.isClosed()) {
                    try {
                        final Socket client = server.accept();
                        Thread handler = new Thread(() -> handleQrSocketClient(client, server, token, cleanLabel, includeBackdropMeta));
                        handler.setDaemon(true);
                        handler.start();
                    } catch (SocketTimeoutException ignored) {
                        // Loop check
                    } catch (Throwable ignored) {
                        break;
                    }
                }
            }, "TvQrPasteServer");
            worker.setDaemon(true);

            synchronized (qrLock) {
                qrServerSocket = server;
                qrServerThread = worker;
            }
            acquireQrWifiLock();
            worker.start();

            JSObject res = new JSObject();
            res.put("url", sessionUrl);
            res.put("token", token);
            res.put("ip", hostIp);
            res.put("port", port);
            call.resolve(res);
        } catch (Exception ex) {
            stopQrPasteInternal();
            call.reject("Unable to start local QR paste server", ex);
        }
    }

    @PluginMethod
    public void stopQrPasteSession(PluginCall call) {
        stopQrPasteInternal();
        call.resolve();
    }

    private File getQrUploadsDir() {
        File dir = new File(getContext().getCacheDir(), "qr_uploads");
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return dir;
    }

    private void cleanupStaleQrUploads(long maxAgeMs) {
        try {
            File dir = new File(getContext().getCacheDir(), "qr_uploads");
            if (!dir.exists() || !dir.isDirectory()) return;
            File[] files = dir.listFiles();
            if (files == null) return;
            long now = System.currentTimeMillis();
            for (File f : files) {
                if (f != null && f.isFile() && (maxAgeMs <= 0L || (now - f.lastModified()) > maxAgeMs)) {
                    f.delete();
                }
            }
        } catch (Throwable ignored) {
            // Ignore cleanup issues
        }
    }

    private String resolveSafeImageMime(String contentType, byte[] data, int len) {
        if (data == null || len < 4) return null;
        int b0 = data[0] & 0xff;
        int b1 = data[1] & 0xff;
        int b2 = data[2] & 0xff;
        int b3 = data[3] & 0xff;

        if (b0 == 0xFF && b1 == 0xD8 && b2 == 0xFF) return "image/jpeg";
        if (b0 == 0x89 && b1 == 0x50 && b2 == 0x4E && b3 == 0x47) return "image/png";
        if (b0 == 0x47 && b1 == 0x49 && b2 == 0x46 && b3 == 0x38) return "image/gif";
        if (b0 == 0x42 && b1 == 0x4D) return "image/bmp";
        if (len >= 12 && b0 == 0x52 && b1 == 0x49 && b2 == 0x46 && b3 == 0x46
            && (data[8] & 0xff) == 0x57 && (data[9] & 0xff) == 0x45 && (data[10] & 0xff) == 0x42 && (data[11] & 0xff) == 0x50) {
            return "image/webp";
        }
        if (len >= 12 && (data[4] & 0xff) == 0x66 && (data[5] & 0xff) == 0x74 && (data[6] & 0xff) == 0x79 && (data[7] & 0xff) == 0x70) {
            String brand = new String(data, 8, 4, StandardCharsets.US_ASCII).toLowerCase(Locale.US);
            if ("avif".equals(brand) || "avis".equals(brand)) return "image/avif";
            if ("heic".equals(brand) || "heix".equals(brand) || "hevc".equals(brand)
                || "mif1".equals(brand) || "msf1".equals(brand) || "heif".equals(brand)) {
                return "image/heic";
            }
            if (contentType != null && contentType.startsWith("image/")) {
                return contentType;
            }
        }
        return null;
    }

    private String extensionForMime(String mime) {
        if ("image/png".equals(mime)) return "png";
        if ("image/webp".equals(mime)) return "webp";
        if ("image/gif".equals(mime)) return "gif";
        if ("image/bmp".equals(mime)) return "bmp";
        if ("image/avif".equals(mime)) return "avif";
        if ("image/heic".equals(mime) || "image/heif".equals(mime)) return "heic";
        return "jpg";
    }

    private String sanitizeUploadDisplayName(String rawHeader, String fallbackExt) {
        String name = "";
        if (rawHeader != null && !rawHeader.trim().isEmpty()) {
            try {
                name = URLDecoder.decode(rawHeader.trim(), "UTF-8");
            } catch (Throwable ignored) {
                name = rawHeader.trim();
            }
        }
        int slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\\\'));
        if (slash >= 0) {
            name = name.substring(slash + 1);
        }
        StringBuilder clean = new StringBuilder();
        for (int i = 0; i < name.length() && clean.length() < 80; i++) {
            char c = name.charAt(i);
            if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')
                || c == '.' || c == '_' || c == '-' || c == ' ') {
                clean.append(c);
            } else if (c >= 32) {
                clean.append('_');
            }
        }
        String result = clean.toString().trim();
        if (result.isEmpty() || ".".equals(result) || "..".equals(result)) {
            return "Phone Photo." + fallbackExt;
        }
        return result;
    }

    private String decodeHeaderMeta(String rawHeader, int maxLen) {
        if (rawHeader == null || rawHeader.trim().isEmpty()) return "";
        String decoded = rawHeader.trim();
        try {
            decoded = URLDecoder.decode(decoded, "UTF-8");
        } catch (Throwable ignored) {
            // Fall back to raw trimmed header
        }
        return sanitizeUploadMetaText(decoded, maxLen);
    }

    private String buildQrPhotoUploadPageHtml(String token, String defaultAlbum) {
        String safePath = "/upload/" + escapeHtmlText(token);
        String safeDefaultAlbum = escapeHtmlText(defaultAlbum);
        return "<!doctype html><html lang=\\"en\\"><head>"
            + "<meta charset=\\"utf-8\\">"
            + "<meta name=\\"viewport\\" content=\\"width=device-width,initial-scale=1\\">"
            + "<title>Upload Photos to TV</title>"
            + "<style>"
            + "body{margin:0;padding:20px;background:#07080A;color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;}"
            + ".card{max-width:460px;margin:0 auto;background:#111520;border:1px solid rgba(255,255,255,.16);border-radius:20px;padding:20px;box-sizing:border-box;}"
            + "h1{margin:0 0 6px;font-size:20px;font-weight:600;}"
            + "p{margin:0 0 14px;font-size:14px;line-height:1.45;color:rgba(248,250,252,.72);}"
            + ".pick{display:flex;align-items:center;justify-content:center;min-height:56px;border-radius:14px;border:1px dashed rgba(255,255,255,.32);background:rgba(255,255,255,.06);color:#fff;font-size:15px;font-weight:600;cursor:pointer;padding:12px;text-align:center;}"
            + "input[type=file]{display:none;}"
            + ".fields{display:flex;flex-direction:column;gap:8px;margin-top:12px;}"
            + ".field{width:100%;min-height:42px;box-sizing:border-box;border-radius:10px;border:1px solid rgba(255,255,255,.18);background:#07080A;color:#fff;padding:10px 12px;font-size:14px;}"
            + ".meta{margin-top:10px;font-size:13px;color:rgba(248,250,252,.78);}"
            + ".primary{margin-top:14px;width:100%;min-height:48px;border-radius:12px;border:none;background:#fff;color:#07080A;font-size:15px;font-weight:600;cursor:pointer;}"
            + ".primary:disabled{opacity:.5;cursor:default;}"
            + ".status{margin-top:12px;font-size:13px;min-height:20px;color:#93C5FD;}"
            + ".err{color:#FCD34D;}.ok{color:#6EE7B7;}"
            + "</style></head><body>"
            + "<div class=\\"card\\">"
            + "<h1>Upload Photos to Ambient TV</h1>"
            + "<p>Pick one or more photos from your phone and optionally label them before uploading.</p>"
            + "<label class=\\"pick\\" for=\\"pf\\">Choose Photos from Phone</label>"
            + "<input id=\\"pf\\" type=\\"file\\" accept=\\"image/*\\" multiple>"
            + "<div id=\\"pm\\" class=\\"meta\\">No photos selected yet.</div>"
            + "<div class=\\"fields\\">"
            + "<input id=\\"pt\\" class=\\"field\\" type=\\"text\\" maxlength=\\"80\\" placeholder=\\"Title (optional)\\" aria-label=\\"Title\\">"
            + "<input id=\\"pa\\" class=\\"field\\" type=\\"text\\" maxlength=\\"64\\" placeholder=\\"Author (optional)\\" aria-label=\\"Author\\">"
            + "<input id=\\"pb\\" class=\\"field\\" type=\\"text\\" maxlength=\\"48\\" placeholder=\\"Album (optional, e.g. Autumn)\\" aria-label=\\"Album\\" value=\\"" + safeDefaultAlbum + "\\">"
            + "</div>"
            + "<button type=\\"button\\" id=\\"ub\\" class=\\"primary\\" disabled>Upload to TV</button>"
            + "<div id=\\"st\\" class=\\"status\\"></div>"
            + "</div>"
            + "<script>"
            + "var pf=document.getElementById('pf'),pm=document.getElementById('pm'),pt=document.getElementById('pt'),pa=document.getElementById('pa'),pb=document.getElementById('pb'),ub=document.getElementById('ub'),st=document.getElementById('st'),picked=[];"
            + "function msg(t,c){st.className='status '+(c||'');st.textContent=t;}"
            + "pf.addEventListener('change',function(){"
            + "picked=Array.prototype.slice.call(pf.files||[],0,50);"
            + "if(picked.length===0){pm.textContent='No photos selected yet.';ub.disabled=true;return;}"
            + "pm.textContent=picked.length+(picked.length===1?' photo selected':' photos selected');ub.disabled=false;msg('');"
            + "});"
            + "function uploadOne(file,idx,total,hdrTitle,hdrAuthor,hdrAlbum){"
            + "return new Promise(function(resolve,reject){"
            + "if(!file||file.size<=0){reject({status:400,error:'Selected photo could not be read on phone.'});return;}"
            + "if(file.size>50*1024*1024){reject({status:400,error:'Each photo must be under 50 MB.'});return;}"
            + "var xhr=new XMLHttpRequest();"
            + "xhr.open('POST','" + safePath + "',true);"
            + "xhr.timeout=120000;"
            + "xhr.setRequestHeader('Content-Type',file.type||'application/octet-stream');"
            + "xhr.setRequestHeader('X-File-Name',encodeURIComponent(file.name||'photo.jpg'));"
            + "xhr.setRequestHeader('X-Photo-Title',hdrTitle);"
            + "xhr.setRequestHeader('X-Photo-Author',hdrAuthor);"
            + "xhr.setRequestHeader('X-Photo-Album',hdrAlbum);"
            + "xhr.upload.onprogress=function(ev){if(ev&&ev.lengthComputable&&ev.total>0){var pct=Math.min(99,Math.round((ev.loaded*100)/ev.total));msg('Uploading '+idx+' of '+total+' ('+pct+'%)...');}};"
            + "xhr.onload=function(){var d={};try{d=JSON.parse(xhr.responseText||'{}');}catch(e){}"
            + "if(xhr.status>=200&&xhr.status<300&&d&&d.ok){resolve(d);}else{reject({status:xhr.status,error:(d&&d.error)||'Upload failed.'});}};"
            + "xhr.ontimeout=function(){reject({status:0,error:'Upload timed out. Keep phone screen awake and check Wi-Fi.'});};"
            + "xhr.onerror=function(){reject({status:0,error:'Connection lost or TV dialog closed. Check your Wi-Fi.'});};"
            + "xhr.send(file);"
            + "});}"
            + "ub.addEventListener('click',function(){"
            + "if(!picked.length)return;"
            + "ub.disabled=true;pf.disabled=true;"
            + "var idx=0,okCount=0;"
            + "var hdrTitle=encodeURIComponent((pt.value||'').trim());"
            + "var hdrAuthor=encodeURIComponent((pa.value||'').trim());"
            + "var hdrAlbum=encodeURIComponent((pb.value||'').trim());"
            + "function next(){"
            + "if(idx>=picked.length){"
            + "pf.disabled=false;ub.disabled=true;pf.value='';picked=[];pm.textContent='Select more photos or close on your TV when done.';"
            + "if(okCount>0){msg('Uploaded '+okCount+(okCount===1?' photo':' photos')+' to your TV!','ok');}"
            + "return;}"
            + "var file=picked[idx];idx++;"
            + "msg('Uploading '+idx+' of '+picked.length+'...');"
            + "uploadOne(file,idx,picked.length,hdrTitle,hdrAuthor,hdrAlbum)"
            + ".then(function(){okCount++;next();})"
            + ".catch(function(er){pf.disabled=false;ub.disabled=false;"
            + "if(er&&(er.status===403||er.status===404||er.status===410)){msg('TV QR dialog was closed. Open QR on TV again if needed.','err');}"
            + "else{msg((er&&er.error)||'Upload failed.','err');}});"
            + "}"
            + "next();"
            + "});"
            + "</script></body></html>";
    }

    private String readAsciiLineFromStream(InputStream in, int maxLen) throws Exception {
        ByteArrayOutputStream lineBuf = new ByteArrayOutputStream();
        int prev = -1;
        int c;
        while (lineBuf.size() < maxLen && (c = in.read()) != -1) {
            if (prev == '\\r' && c == '\\n') {
                byte[] arr = lineBuf.toByteArray();
                return new String(arr, 0, Math.max(0, arr.length - 1), StandardCharsets.US_ASCII);
            }
            lineBuf.write(c);
            prev = c;
        }
        return null;
    }

    private void handleQrPhotoSocketClient(Socket client, ServerSocket expectedSocket, String expectedToken, String defaultAlbum) {
        File tempPartFile = null;
        File finalOutFile = null;
        try {
            client.setSoTimeout(120000);
            InputStream rawIn = new BufferedInputStream(client.getInputStream(), 32768);
            OutputStream out = client.getOutputStream();

            ByteArrayOutputStream headerBuf = new ByteArrayOutputStream();
            int b;
            int headerLimit = 8192;
            boolean headersEnded = false;
            while (headerBuf.size() < headerLimit && (b = rawIn.read()) != -1) {
                headerBuf.write(b);
                int sz = headerBuf.size();
                byte[] arr = headerBuf.toByteArray();
                if (sz >= 4 && arr[sz - 4] == '\\r' && arr[sz - 3] == '\\n' && arr[sz - 2] == '\\r' && arr[sz - 1] == '\\n') {
                    headersEnded = true;
                    break;
                }
            }
            if (!headersEnded) {
                writeHttpResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Malformed request");
                return;
            }

            String headerText = new String(headerBuf.toByteArray(), StandardCharsets.ISO_8859_1);
            String[] lines = headerText.split("\\r\\n");
            if (lines.length == 0) {
                writeHttpResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Bad request");
                return;
            }
            String[] reqParts = lines[0].split(" ");
            if (reqParts.length < 2) {
                writeHttpResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Bad request line");
                return;
            }
            String method = reqParts[0].toUpperCase(Locale.US);
            String rawPath = reqParts[1];
            int qIdx = rawPath.indexOf('?');
            String path = qIdx >= 0 ? rawPath.substring(0, qIdx) : rawPath;

            String expectedPath = "/upload/" + expectedToken;
            if (!expectedPath.equals(path)) {
                writeHttpResponse(out, 403, "Forbidden", "text/plain; charset=utf-8", "Invalid or expired QR upload session.");
                return;
            }

            if ("GET".equals(method)) {
                synchronized (qrLock) {
                    if (qrServerSocket != expectedSocket) {
                        writeHttpResponse(out, 410, "Gone", "text/plain; charset=utf-8", "TV QR dialog was closed.");
                        return;
                    }
                }
                writeHttpResponse(out, 200, "OK", "text/html; charset=utf-8", buildQrPhotoUploadPageHtml(expectedToken, defaultAlbum));
                return;
            }

            if (!"POST".equals(method)) {
                writeHttpResponse(out, 405, "Method Not Allowed", "text/plain; charset=utf-8", "Method not allowed");
                return;
            }

            if (qrUploadCount.get() >= 200) {
                writeHttpResponse(out, 429, "Too Many Requests", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"Session upload limit (200 photos) reached. Reopen QR dialog to add more.\\"}");
                return;
            }

            long contentLength = -1;
            String transferEncoding = "";
            String expectHeader = "";
            String contentType = "";
            String fileNameHeader = "";
            String photoTitleHeader = "";
            String photoAuthorHeader = "";
            String photoAlbumHeader = "";
            boolean hasAlbumHeader = false;
            for (int i = 1; i < lines.length; i++) {
                int colon = lines[i].indexOf(':');
                if (colon <= 0) continue;
                String hName = lines[i].substring(0, colon).trim().toLowerCase(Locale.US);
                String hVal = lines[i].substring(colon + 1).trim();
                if ("content-length".equals(hName)) {
                    try {
                        contentLength = Long.parseLong(hVal);
                    } catch (NumberFormatException ignored) {
                        contentLength = -2;
                    }
                } else if ("transfer-encoding".equals(hName)) {
                    transferEncoding = hVal.toLowerCase(Locale.US);
                } else if ("expect".equals(hName)) {
                    expectHeader = hVal;
                } else if ("content-type".equals(hName)) {
                    contentType = hVal.toLowerCase(Locale.US);
                } else if ("x-file-name".equals(hName)) {
                    fileNameHeader = hVal;
                } else if ("x-photo-title".equals(hName)) {
                    photoTitleHeader = hVal;
                } else if ("x-photo-author".equals(hName)) {
                    photoAuthorHeader = hVal;
                } else if ("x-photo-album".equals(hName)) {
                    photoAlbumHeader = hVal;
                    hasAlbumHeader = true;
                }
            }

            if ("100-continue".equalsIgnoreCase(expectHeader)) {
                out.write("HTTP/1.1 100 Continue\\r\\n\\r\\n".getBytes(StandardCharsets.US_ASCII));
                out.flush();
            }

            boolean isChunked = transferEncoding.contains("chunked");
            long maxBytes = 50L * 1024L * 1024L;
            if (!isChunked && (contentLength <= 0 || contentLength > maxBytes)) {
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"Each photo must be under 50 MB.\\"}");
                return;
            }

            File dir = getQrUploadsDir();
            String dirCanonical = dir.getCanonicalPath();
            long seq = qrUploadSeq.incrementAndGet();
            tempPartFile = new File(dir, "qr_part_" + System.currentTimeMillis() + "_" + seq + ".tmp");
            if (!tempPartFile.getCanonicalPath().startsWith(dirCanonical + File.separator)) {
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"Invalid destination path.\\"}");
                return;
            }

            byte[] headBuf = new byte[64];
            int headLen = 0;
            long totalWritten = 0L;
            byte[] ioBuf = new byte[32768];
            boolean bodyTooLarge = false;
            boolean incompleteBody = false;

            try (FileOutputStream fos = new FileOutputStream(tempPartFile)) {
                if (isChunked) {
                    while (true) {
                        String sizeLine = readAsciiLineFromStream(rawIn, 128);
                        if (sizeLine == null) {
                            incompleteBody = true;
                            break;
                        }
                        int semi = sizeLine.indexOf(';');
                        String hexPart = (semi >= 0 ? sizeLine.substring(0, semi) : sizeLine).trim();
                        if (hexPart.isEmpty()) {
                            incompleteBody = true;
                            break;
                        }
                        long chunkLen;
                        try {
                            chunkLen = Long.parseLong(hexPart, 16);
                        } catch (NumberFormatException ex) {
                            incompleteBody = true;
                            break;
                        }
                        if (chunkLen < 0) {
                            incompleteBody = true;
                            break;
                        }
                        if (chunkLen == 0L) {
                            // Consume optional trailer lines until empty line
                            String trailer;
                            while ((trailer = readAsciiLineFromStream(rawIn, 512)) != null && !trailer.isEmpty()) {
                                // Drain trailers
                            }
                            break;
                        }
                        if (totalWritten + chunkLen > maxBytes) {
                            bodyTooLarge = true;
                            break;
                        }
                        long remainingChunk = chunkLen;
                        while (remainingChunk > 0) {
                            int toRead = (int) Math.min(ioBuf.length, remainingChunk);
                            int r = rawIn.read(ioBuf, 0, toRead);
                            if (r == -1) {
                                incompleteBody = true;
                                break;
                            }
                            if (headLen < headBuf.length) {
                                int copyHead = Math.min(r, headBuf.length - headLen);
                                System.arraycopy(ioBuf, 0, headBuf, headLen, copyHead);
                                headLen += copyHead;
                            }
                            fos.write(ioBuf, 0, r);
                            totalWritten += r;
                            remainingChunk -= r;
                        }
                        if (incompleteBody) break;
                        // Trailing CRLF after chunk data
                        int c1 = rawIn.read();
                        int c2 = rawIn.read();
                        if (c1 != '\\r' || c2 != '\\n') {
                            incompleteBody = true;
                            break;
                        }
                    }
                } else {
                    long remaining = contentLength;
                    while (remaining > 0) {
                        int toRead = (int) Math.min(ioBuf.length, remaining);
                        int r = rawIn.read(ioBuf, 0, toRead);
                        if (r == -1) {
                            incompleteBody = true;
                            break;
                        }
                        if (headLen < headBuf.length) {
                            int copyHead = Math.min(r, headBuf.length - headLen);
                            System.arraycopy(ioBuf, 0, headBuf, headLen, copyHead);
                            headLen += copyHead;
                        }
                        fos.write(ioBuf, 0, r);
                        totalWritten += r;
                        remaining -= r;
                    }
                }
                fos.flush();
            }

            if (bodyTooLarge || totalWritten > maxBytes) {
                tempPartFile.delete();
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"Each photo must be under 50 MB.\\"}");
                return;
            }
            if (incompleteBody || totalWritten <= 0 || (!isChunked && totalWritten != contentLength)) {
                tempPartFile.delete();
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"Incomplete image upload.\\"}");
                return;
            }

            String safeMime = resolveSafeImageMime(contentType, headBuf, headLen);
            if (safeMime == null) {
                tempPartFile.delete();
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"Unsupported image format.\\"}");
                return;
            }

            int slot = qrUploadCount.incrementAndGet();
            if (slot > 200) {
                tempPartFile.delete();
                writeHttpResponse(out, 429, "Too Many Requests", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"Session upload limit (200 photos) reached. Reopen QR dialog to add more.\\"}");
                return;
            }

            String ext = extensionForMime(safeMime);
            String displayName = sanitizeUploadDisplayName(fileNameHeader, ext);
            String cleanTitle = decodeHeaderMeta(photoTitleHeader, 80);
            String cleanAuthor = decodeHeaderMeta(photoAuthorHeader, 64);
            String cleanAlbum = hasAlbumHeader ? decodeHeaderMeta(photoAlbumHeader, 48) : defaultAlbum;
            finalOutFile = new File(dir, "qr_" + System.currentTimeMillis() + "_" + seq + "." + ext);
            if (!finalOutFile.getCanonicalPath().startsWith(dirCanonical + File.separator)) {
                tempPartFile.delete();
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"Invalid destination path.\\"}");
                return;
            }

            if (!tempPartFile.renameTo(finalOutFile)) {
                try (FileInputStream fis = new FileInputStream(tempPartFile);
                     FileOutputStream fos2 = new FileOutputStream(finalOutFile)) {
                    int nr;
                    while ((nr = fis.read(ioBuf)) != -1) {
                        fos2.write(ioBuf, 0, nr);
                    }
                    fos2.flush();
                }
                tempPartFile.delete();
            }
            tempPartFile = null;

            synchronized (qrLock) {
                if (qrServerSocket != expectedSocket) {
                    finalOutFile.delete();
                    writeHttpResponse(out, 410, "Gone", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"TV QR dialog was closed.\\"}");
                    return;
                }
            }

            writeHttpResponse(out, 200, "OK", "application/json; charset=utf-8", "{\\"ok\\":true}");

            JSObject eventData = new JSObject();
            eventData.put("token", expectedToken);
            eventData.put("filePath", finalOutFile.getAbsolutePath());
            eventData.put("fileName", displayName);
            eventData.put("mimeType", safeMime);
            eventData.put("title", cleanTitle);
            eventData.put("author", cleanAuthor);
            eventData.put("album", cleanAlbum);
            notifyListeners("qrPhotoUploaded", eventData);
        } catch (Throwable ignored) {
            if (tempPartFile != null && tempPartFile.exists()) {
                tempPartFile.delete();
            }
            if (finalOutFile != null && finalOutFile.exists()) {
                finalOutFile.delete();
            }
        } finally {
            try {
                client.close();
            } catch (Throwable ignored) {
                // Ignore
            }
        }
    }

    @PluginMethod
    public void startQrPhotoUploadSession(PluginCall call) {
        stopQrPasteInternal();
        cleanupStaleQrUploads(15L * 60L * 1000L);

        final String cleanDefaultAlbum = sanitizeUploadMetaText(call.getString("defaultAlbum", ""), 48);

        InetAddress lanAddr = resolveLocalLanIpv4();
        if (lanAddr == null) {
            call.reject("No active Wi-Fi or Ethernet IPv4 address found.");
            return;
        }

        try {
            final ServerSocket server = new ServerSocket(0, 32);
            server.setReuseAddress(true);
            server.setSoTimeout(1500);
            final String token = generateQrToken();
            final int port = server.getLocalPort();
            final String hostIp = lanAddr.getHostAddress();
            final String sessionUrl = "http://" + hostIp + ":" + port + "/upload/" + token;

            Thread worker = new Thread(() -> {
                while (!Thread.currentThread().isInterrupted() && !server.isClosed()) {
                    try {
                        final Socket client = server.accept();
                        Thread handler = new Thread(() -> handleQrPhotoSocketClient(client, server, token, cleanDefaultAlbum));
                        handler.setDaemon(true);
                        handler.start();
                    } catch (SocketTimeoutException ignored) {
                        // Loop check
                    } catch (Throwable ignored) {
                        break;
                    }
                }
            }, "TvQrPhotoUploadServer");
            worker.setDaemon(true);

            synchronized (qrLock) {
                qrServerSocket = server;
                qrServerThread = worker;
                qrUploadCount.set(0);
            }
            acquireQrWifiLock();
            worker.start();

            JSObject res = new JSObject();
            res.put("url", sessionUrl);
            res.put("token", token);
            res.put("ip", hostIp);
            res.put("port", port);
            call.resolve(res);
        } catch (Exception ex) {
            stopQrPasteInternal();
            call.reject("Unable to start local QR photo upload server", ex);
        }
    }

    @PluginMethod
    public void stopQrPhotoUploadSession(PluginCall call) {
        stopQrPasteInternal();
        call.resolve();
    }

    @PluginMethod
    public void consumeQrUploadedFile(PluginCall call) {
        String rawPath = call.getString("filePath", "");
        if (rawPath != null && !rawPath.trim().isEmpty()) {
            try {
                File dir = getQrUploadsDir();
                String dirCanonical = dir.getCanonicalPath();
                File target = new File(rawPath);
                if (target.exists() && target.isFile() && target.getCanonicalPath().startsWith(dirCanonical + File.separator)) {
                    target.delete();
                }
            } catch (Throwable ignored) {
                // Ignore delete errors
            }
        }
        call.resolve();
    }

    private String sanitizeWeatherTagCode(String raw) {
        if (raw == null) return null;
        String clean = raw.trim().toLowerCase(Locale.US);
        if ("none".equals(clean) || "clear".equals(clean) || "cloudy".equals(clean)
            || "rainy".equals(clean) || "stormy".equals(clean)
            || "snowy".equals(clean) || "foggy".equals(clean)) {
            return clean;
        }
        return null;
    }

    private boolean isSafeRemoteHttpUrl(String rawUrl) {
        if (rawUrl == null) return false;
        String trimmed = rawUrl.trim();
        String lower = trimmed.toLowerCase(Locale.US);
        if (!(lower.startsWith("https://") || lower.startsWith("http://"))) return false;
        if (trimmed.length() < 10 || trimmed.length() > 2048 || trimmed.contains(" ")) return false;
        for (int i = 0; i < trimmed.length(); i++) {
            char c = trimmed.charAt(i);
            if (c < 32 || c == 127) return false;
        }
        return true;
    }

    private String sanitizeSearchSourceName(String raw) {
        if (raw == null) return null;
        String clean = raw.trim();
        if ("Wikimedia Commons".equals(clean)
            || "Openverse".equals(clean)
            || "Poly Haven".equals(clean)
            || "NASA Archive".equals(clean)
            || "Cleveland Museum".equals(clean)
            || "Art Institute of Chicago".equals(clean)) {
            return clean;
        }
        return null;
    }

    private static final java.util.regex.Pattern QR_HARD_EXPLICIT_PATTERN = java.util.regex.Pattern.compile(
        "(?i)\\\\b(porn|porno|pornography|pornographic|xxx|nsfw|hentai|rule34|rule 34|onlyfans|fansly|chaturbate|pornhub|xvideos|xnxx|xhamster|redtube|youporn|brazzers|bangbros|playboy|penthouse|hustler|fleshlight|dildo|vibrator|buttplug|orgasm|masturbat\\\\w*|ejaculat\\\\w*|cumshot|blowjob|handjob|rimjob|footjob|titjob|deepthroat|creampie|gangbang|threesome|orgy|orgies|bukkake|bdsm|bondage|fetish|dominatrix|femdom|cuckold|milf|dilf|gilf|incest|stepmom|stepsis|upskirt|downblouse|cameltoe|camel toe|penis|penises|vagina|vaginal|vulva|clitoris|clitoral|scrotum|testicle\\\\w*|labia|pubic|erection|hardcore|softcore|striptease|stripper\\\\w*|camgirl\\\\w*|camboy\\\\w*|webcam model\\\\w*|escort\\\\w*|brothel|prostitut\\\\w*|hooker|slut\\\\w*|whore\\\\w*|fuck\\\\w*|titty|titties|boobs|boobies|nipple\\\\w*|areola\\\\w*|topless|bottomless|microkini|pasties|boudoir|glamour nude|glamour photo\\\\w*|erotic photo\\\\w*|erotic model\\\\w*|erotic nude|sex toy|sex tape|sex scene|sex video|sexual intercourse|sexual act|smut|kinky|nudism|nudist|naturism|naturist|skinny dipping|nude beach\\\\w*|fkk|freikorperkultur|aktfoto\\\\w*|lingerie model\\\\w*|bikini model\\\\w*|thong bikini)\\\\b"
    );

    private static final java.util.regex.Pattern QR_NUDITY_PATTERN = java.util.regex.Pattern.compile(
        "(?i)\\\\b(nude|nudes|nudity|naked|nudite|nackt|nacktheit|desnudo|desnudos|desnuda|nudez|naakt|naken|nakenhet|nogen|femme nue|homme nu|corps nu|aktfotografie|weiblicher akt|mannlicher akt|erotic|erotica|sensual|undressed|unclothed|au naturel|bare breasts|female breasts|human breasts|exposed breasts|naked breasts|human buttocks|naked buttocks|bare buttocks|genitalia|genitals|lingerie|underwear|panties|thong|corset|burlesque|pinup|pin up|swimsuit model\\\\w*|bodypaint\\\\w*|body painting|figure model\\\\w*|life model\\\\w*|bathing beauty|sunbath\\\\w*)\\\\b"
    );

    private static final java.util.regex.Pattern QR_PHOTO_MARKER_PATTERN = java.util.regex.Pattern.compile(
        "(?i)\\\\b(photo|photos|photograph|photographs|photographed|photography|photographer|selfie|selfies|webcam|dslr|nikon|canon|sony|leica|fujifilm|pentax|olympus|kodak|polaroid|flickr|deviantart|unsplash|pexels|shutterstock|getty images|stock photo|photoshoot|photo shoot|model shoot|studio shoot|glamour|beach|poolside|bedroom|bathroom|hotel room|locker room|dressing room|shower|bathtub|cosplay|nudity in photography|female nudity in photography|male nudity in photography|erotic photography|glamour photography|artistic nude photography|fine art photography)\\\\b"
    );

    private static final java.util.regex.Pattern QR_CLASSICAL_ART_PATTERN = java.util.regex.Pattern.compile(
        "(?i)\\\\b(painting|paintings|oil on canvas|oil painting|tempera|fresco|frescoes|mural|watercolor|watercolour|gouache|pastel on|sculpture|sculptures|sculpted|statue|statues|statuary|bust|marble|bronze|terracotta|limestone|sandstone|alabaster|bas relief|relief carving|engraving|etching|woodcut|lithograph|charcoal drawing|drawing|sketch|renaissance|baroque|neoclassical|rococo|mannerism|romanticism|classical antiquity|greco roman|hellenistic|ancient greek|ancient roman|mythology|mythological|allegory|botticelli|michelangelo|titian|rubens|bouguereau|cabanel|ingres|velazquez|rembrandt|goya|caravaggio|raphael|donatello|bernini|canova|rodin|degas|renoir|courbet|manet|museum|louvre|uffizi|prado|hermitage|rijksmuseum|metropolitan museum|national gallery|cleveland museum|art institute of chicago)\\\\b"
    );

    private static final java.util.regex.Pattern QR_PHOTO_QUERY_INTENT_PATTERN = java.util.regex.Pattern.compile(
        "(?i)\\\\b(photo|photos|photograph|photographs|photography|selfie|woman|women|girl|girls|man|men|people|person|beach|beaches|couple|couples|lady|ladies|female|male|teen|teens|asian|blonde|brunette|real|hot|sexy)\\\\b"
    );

    private String normalizeSafetyTokens(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        String decoded = raw.replaceAll("<[^>]+>", " ");
        try {
            if (decoded.indexOf('%') >= 0) {
                decoded = java.net.URLDecoder.decode(decoded.replace("+", "%2B"), "UTF-8");
            }
        } catch (Throwable ignored) {
            // Ignore malformed URL escapes
        }
        String folded = java.text.Normalizer.normalize(decoded.toLowerCase(Locale.US), java.text.Normalizer.Form.NFKD)
            .replaceAll("[\\\\u0300-\\\\u036f]", "");
        return folded.replaceAll("[_/.|,;:()\\\\[\\\\]{}#?&=+'\\"!-]+", " ").replaceAll("\\\\s+", " ").trim();
    }

    private boolean isUnsafeQrQuery(String rawQuery) {
        String norm = normalizeSafetyTokens(rawQuery);
        if (norm.isEmpty()) return false;
        if (QR_HARD_EXPLICIT_PATTERN.matcher(norm).find()) return true;
        if (QR_NUDITY_PATTERN.matcher(norm).find()) {
            return !(QR_CLASSICAL_ART_PATTERN.matcher(norm).find()
                && !QR_PHOTO_QUERY_INTENT_PATTERN.matcher(norm).find());
        }
        return false;
    }

    private boolean isUnsafeQrCandidate(String title, String url, String sourceUrl, String creator) {
        String combined = normalizeSafetyTokens((title != null ? title : "") + " " + (url != null ? url : "") + " " + (sourceUrl != null ? sourceUrl : "") + " " + (creator != null ? creator : ""));
        if (combined.isEmpty()) return false;
        if (QR_HARD_EXPLICIT_PATTERN.matcher(combined).find()) return true;
        if (!QR_NUDITY_PATTERN.matcher(combined).find()) return false;
        if (QR_PHOTO_MARKER_PATTERN.matcher(combined).find()) return true;
        return !QR_CLASSICAL_ART_PATTERN.matcher(combined).find();
    }

    private String buildDefaultSourcesJsArray(JSArray rawSources) {
        String[] all = new String[] {
            "Wikimedia Commons",
            "Openverse",
            "Poly Haven",
            "NASA Archive",
            "Cleveland Museum",
            "Art Institute of Chicago"
        };
        if (rawSources == null || rawSources.length() == 0) {
            StringBuilder sb = new StringBuilder("[");
            for (int i = 0; i < all.length; i++) {
                if (i > 0) sb.append(',');
                sb.append('"').append(all[i]).append('"');
            }
            sb.append(']');
            return sb.toString();
        }
        java.util.List<String> valid = new java.util.ArrayList<>();
        for (int i = 0; i < rawSources.length(); i++) {
            String s = sanitizeSearchSourceName(rawSources.optString(i, ""));
            if (s != null && !valid.contains(s)) {
                valid.add(s);
            }
        }
        if (valid.isEmpty()) {
            return buildDefaultSourcesJsArray(null);
        }
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < valid.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append('"').append(valid.get(i)).append('"');
        }
        sb.append(']');
        return sb.toString();
    }

    private String buildQrImageSearchHtml(String token, String defaultAlbum, String defaultQuery, String defaultSourcesJs) {
        String safePath = "/s/" + escapeHtmlText(token);
        String safeAlbum = escapeHtmlText(defaultAlbum != null ? defaultAlbum : "");
        String safeQuery = escapeHtmlText(defaultQuery != null ? defaultQuery : "");
        String safeSourcesJs = (defaultSourcesJs != null && !defaultSourcesJs.isEmpty())
            ? defaultSourcesJs
            : "['Wikimedia Commons','Openverse','Poly Haven','NASA Archive','Cleveland Museum','Art Institute of Chicago']";
        return "<!doctype html><html lang=\\"en\\"><head>"
            + "<meta charset=\\"utf-8\\">"
            + "<meta name=\\"viewport\\" content=\\"width=device-width,initial-scale=1\\">"
            + "<title>Search TV Backdrops</title>"
            + "<style>"
            + "*{box-sizing:border-box;}"
            + "body{margin:0;padding:16px;background:#07080A;color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;}"
            + ".wrap{max-width:680px;margin:0 auto;display:flex;flex-direction:column;gap:14px;}"
            + ".card{background:#111520;border:1px solid rgba(255,255,255,.15);border-radius:18px;padding:16px;}"
            + "h1{margin:0 0 4px;font-size:19px;font-weight:600;}"
            + "p{margin:0 0 12px;font-size:13px;line-height:1.45;color:rgba(248,250,252,.72);}"
            + "input[type=text]{width:100%;min-height:44px;border-radius:12px;border:1px solid rgba(255,255,255,.22);background:#07080A;color:#fff;padding:10px 12px;font-size:15px;}"
            + ".row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;}"
            + "button{min-height:44px;border-radius:12px;border:none;font-size:13px;font-weight:600;cursor:pointer;padding:10px 14px;flex:1;}"
            + ".pri{background:#fff;color:#07080A;}.sec{background:rgba(255,255,255,.1);color:#fff;border:1px solid rgba(255,255,255,.18);}"
            + ".tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px;}"
            + ".tag{flex:0 0 auto;min-height:36px;padding:6px 11px;border-radius:10px;font-size:12px;background:rgba(255,255,255,.07);color:rgba(248,250,252,.82);border:1px solid rgba(255,255,255,.16);}"
            + ".tag.on{background:#fff;color:#07080A;border-color:#fff;}"
            + ".grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;margin-top:12px;}"
            + ".item{position:relative;border-radius:14px;overflow:hidden;border:2px solid rgba(255,255,255,.14);background:#090B10;cursor:pointer;}"
            + ".item.sel{border-color:#fff;box-shadow:0 0 0 2px rgba(255,255,255,.22);}"
            + ".item img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;background:#10141E;}"
            + ".chk{position:absolute;top:8px;right:8px;width:24px;height:24px;border-radius:8px;border:2px solid #fff;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;color:#07080A;}"
            + ".item.sel .chk{background:#fff;}"
            + ".meta{padding:8px 10px;font-size:11px;color:rgba(248,250,252,.72);}"
            + ".title{font-weight:600;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:2px;}"
            + ".sub{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:rgba(248,250,252,.58);}"
            + ".st{margin-top:10px;font-size:13px;color:#93C5FD;min-height:18px;}"
            + ".err{color:#FCD34D;}.ok{color:#6EE7B7;}"
            + "</style></head><body><div class=\\"wrap\\">"
            + "<div class=\\"card\\">"
            + "<h1>Search Widescreen Backdrops</h1>"
            + "<p>Send a search phrase to your TV screen, or search selected free-use public archives right here for 1280×720+ landscape HD images · Powered by Poly Haven.</p>"
            + "<input id=\\"q\\" type=\\"text\\" maxlength=\\"100\\" value=\\"" + safeQuery + "\\" placeholder=\\"e.g. aurora borealis, autumn mountain, nebula\\" aria-label=\\"Search keywords\\">"
            + "<div class=\\"row\\">"
            + "<button type=\\"button\\" id=\\"btnTv\\" class=\\"sec\\">Search on TV</button>"
            + "<button type=\\"button\\" id=\\"btnPhone\\" class=\\"pri\\">Search on Phone</button>"
            + "</div>"
            + "<div style=\\"margin-top:12px\\">"
            + "<div style=\\"font-size:11px;font-weight:600;color:rgba(248,250,252,.65);margin-bottom:4px\\">Search Sources</div>"
            + "<div id=\\"srcs\\" class=\\"tags\\" style=\\"margin-top:0\\"></div>"
            + "</div>"
            + "<div style=\\"margin-top:12px\\">"
            + "<input id=\\"alb\\" type=\\"text\\" maxlength=\\"48\\" value=\\"" + safeAlbum + "\\" placeholder=\\"Album name (optional, e.g. Autumn)\\" aria-label=\\"Album name\\">"
            + "<div id=\\"tags\\" class=\\"tags\\"></div>"
            + "</div>"
            + "<div id=\\"st\\" class=\\"st\\"></div>"
            + "</div>"
            + "<div id=\\"resCard\\" class=\\"card\\" style=\\"display:none\\">"
            + "<div class=\\"row\\" style=\\"margin-top:0;align-items:center\\">"
            + "<span id=\\"cnt\\" style=\\"font-size:13px;font-weight:600;flex:1\\">0 results</span>"
            + "<button type=\\"button\\" id=\\"btnAll\\" class=\\"sec\\" style=\\"flex:0 0 auto;min-height:36px;padding:6px 12px\\">Select All</button>"
            + "<button type=\\"button\\" id=\\"btnSend\\" class=\\"pri\\" style=\\"flex:0 0 auto;min-height:36px;padding:6px 14px\\">Send Selected (0)</button>"
            + "</div>"
            + "<div id=\\"grid\\" class=\\"grid\\"></div>"
            + "<div id=\\"moreRow\\" class=\\"row\\" style=\\"margin-top:12px;display:none\\">"
            + "<button type=\\"button\\" id=\\"btnMore\\" class=\\"sec\\">More Results</button>"
            + "</div>"
            + "</div></div>"
            + "<script>"
            + "var PATH='" + safePath + "';"
            + "var qEl=document.getElementById('q'),albEl=document.getElementById('alb'),stEl=document.getElementById('st'),gridEl=document.getElementById('grid'),resCard=document.getElementById('resCard'),cntEl=document.getElementById('cnt'),btnSend=document.getElementById('btnSend'),btnAll=document.getElementById('btnAll'),moreRow=document.getElementById('moreRow'),btnMore=document.getElementById('btnMore');"
            + "var allSrcs=[['Wikimedia Commons','Wikimedia Commons'],['Openverse','Openverse'],['Poly Haven','Poly Haven (CC0)'],['NASA Archive','NASA Archive'],['Cleveland Museum','Cleveland Museum'],['Art Institute of Chicago','Art Institute of Chicago']];"
            + "var selSrc=" + safeSourcesJs + ";"
            + "var weatherOpts=[['none','Always Eligible'],['clear','Sunny'],['cloudy','Cloudy'],['rainy','Rainy'],['stormy','Stormy'],['snowy','Snowy'],['foggy','Foggy']];"
            + "var wTags=['none'],results=[],sel={},curQuery='',curSources=[],curPage=1,hasMore=false,loadingMore=false;"
            + "function msg(t,c){stEl.className='st '+(c||'');stEl.textContent=t;}"
            + "function renderSources(){var box=document.getElementById('srcs');box.innerHTML='';var allOn=selSrc.length===allSrcs.length;var ab=document.createElement('button');ab.type='button';ab.className='tag'+(allOn?' on':'');ab.textContent=allOn?'Clear All':'All Sources';ab.onclick=function(){selSrc=allOn?[]:allSrcs.map(function(o){return o[0];});renderSources();};box.appendChild(ab);allSrcs.forEach(function(o){var on=selSrc.indexOf(o[0])>=0;var b=document.createElement('button');b.type='button';b.className='tag'+(on?' on':'');b.textContent=(on?'✓ ':'')+o[1];b.onclick=function(){var ix=selSrc.indexOf(o[0]);if(ix>=0)selSrc.splice(ix,1);else selSrc.push(o[0]);renderSources();};box.appendChild(b);});}"
            + "renderSources();"
            + "function renderTags(){var box=document.getElementById('tags');box.innerHTML='';weatherOpts.forEach(function(o){var b=document.createElement('button');b.type='button';b.className='tag'+(wTags.indexOf(o[0])>=0?' on':'');b.textContent=o[1];b.onclick=function(){if(o[0]==='none'){wTags=['none'];}else{var arr=wTags.filter(function(x){return x!=='none';});var idx=arr.indexOf(o[0]);if(idx>=0)arr.splice(idx,1);else arr.push(o[0]);wTags=arr.length?arr:['none'];}renderTags();};box.appendChild(b);});}"
            + "renderTags();"
            + "function isWide(w,h){if(!(w>=1280&&h>=720))return false;var r=w/h;if(r<1.25||r>2.45)return false;return Math.min(h,Math.round(w*9/16))>=720;}"
            + "function httpsUrl(u){u=String(u||'');return u.toLowerCase().indexOf('http://')===0?'https://'+u.slice(7):u;}"
            + "function cleanTxt(s,m){return String(s||'').replace(/<[^>]+>/g,' ').replace(/&amp;/gi,'&').replace(/\\\\s+/g,' ').trim().slice(0,m);}"
            + "function normSafe(s){var qt=String.fromCharCode(34),sq=String.fromCharCode(39);var t=String(s||'').replace(/<[^>]+>/g,' ').replace(/&nbsp;/gi,' ').replace(/&amp;/gi,'&').replace(/&quot;/gi,qt).replace(/&#39;|&apos;/gi,sq);try{if(t.indexOf('%')>=0)t=decodeURIComponent(t);}catch(e){}if(t.normalize)t=t.normalize('NFKD').replace(/[\\\\u0300-\\\\u036f]/g,'');return t.toLowerCase().replace(/[_/.|,;:()\\\\[\\\\]{}#?&=+'\\"!-]+/g,' ').replace(/\\\\s+/g,' ').trim();}"
            + "var SF_HARD=/\\\\b(porn|porno|pornography|pornographic|xxx|nsfw|hentai|rule34|rule 34|onlyfans|fansly|chaturbate|pornhub|xvideos|xnxx|xhamster|redtube|youporn|brazzers|bangbros|playboy|penthouse|hustler|fleshlight|dildo|vibrator|buttplug|orgasm|masturbat\\\\w*|ejaculat\\\\w*|cumshot|blowjob|handjob|rimjob|footjob|titjob|deepthroat|creampie|gangbang|threesome|orgy|orgies|bukkake|bdsm|bondage|fetish|dominatrix|femdom|cuckold|milf|dilf|gilf|incest|stepmom|stepsis|upskirt|downblouse|cameltoe|camel toe|penis|penises|vagina|vaginal|vulva|clitoris|clitoral|scrotum|testicle\\\\w*|labia|pubic|erection|hardcore|softcore|striptease|stripper\\\\w*|camgirl\\\\w*|camboy\\\\w*|webcam model\\\\w*|escort\\\\w*|brothel|prostitut\\\\w*|hooker|slut\\\\w*|whore\\\\w*|fuck\\\\w*|titty|titties|boobs|boobies|nipple\\\\w*|areola\\\\w*|topless|bottomless|microkini|pasties|boudoir|glamour nude|glamour photo\\\\w*|erotic photo\\\\w*|erotic model\\\\w*|erotic nude|sex toy|sex tape|sex scene|sex video|sexual intercourse|sexual act|smut|kinky|nudism|nudist|naturism|naturist|skinny dipping|nude beach\\\\w*|fkk|freikorperkultur|aktfoto\\\\w*|lingerie model\\\\w*|bikini model\\\\w*|thong bikini)\\\\b/i;"
            + "var SF_NUDE=/\\\\b(nude|nudes|nudity|naked|nudite|nackt|nacktheit|desnudo|desnudos|desnuda|nudez|naakt|naken|nakenhet|nogen|femme nue|homme nu|corps nu|aktfotografie|weiblicher akt|mannlicher akt|erotic|erotica|sensual|undressed|unclothed|au naturel|bare breasts|female breasts|human breasts|exposed breasts|naked breasts|human buttocks|naked buttocks|bare buttocks|genitalia|genitals|lingerie|underwear|panties|thong|corset|burlesque|pinup|pin up|swimsuit model\\\\w*|bodypaint\\\\w*|body painting|figure model\\\\w*|life model\\\\w*|bathing beauty|sunbath\\\\w*)\\\\b/i;"
            + "var SF_PHOTO=/\\\\b(photo|photos|photograph|photographs|photographed|photography|photographer|selfie|selfies|webcam|dslr|nikon|canon|sony|leica|fujifilm|pentax|olympus|kodak|polaroid|flickr|deviantart|unsplash|pexels|shutterstock|getty images|stock photo|photoshoot|photo shoot|model shoot|studio shoot|glamour|beach|poolside|bedroom|bathroom|hotel room|locker room|dressing room|shower|bathtub|cosplay|nudity in photography|female nudity in photography|male nudity in photography|erotic photography|glamour photography|artistic nude photography|fine art photography)\\\\b/i;"
            + "var SF_ART=/\\\\b(painting|paintings|oil on canvas|oil painting|tempera|fresco|frescoes|mural|watercolor|watercolour|gouache|pastel on|sculpture|sculptures|sculpted|statue|statues|statuary|bust|marble|bronze|terracotta|limestone|sandstone|alabaster|bas relief|relief carving|engraving|etching|woodcut|lithograph|charcoal drawing|drawing|sketch|renaissance|baroque|neoclassical|rococo|mannerism|romanticism|classical antiquity|greco roman|hellenistic|ancient greek|ancient roman|mythology|mythological|allegory|botticelli|michelangelo|titian|rubens|bouguereau|cabanel|ingres|velazquez|rembrandt|goya|caravaggio|raphael|donatello|bernini|canova|rodin|degas|renoir|courbet|manet|museum|louvre|uffizi|prado|hermitage|rijksmuseum|metropolitan museum|national gallery|cleveland museum|art institute of chicago)\\\\b/i;"
            + "var SF_PHOTO_INTENT=/\\\\b(photo|photos|photograph|photographs|photography|selfie|woman|women|girl|girls|man|men|people|person|beach|beaches|couple|couples|lady|ladies|female|male|teen|teens|asian|blonde|brunette|real|hot|sexy)\\\\b/i;"
            + "function isArtQ(q){var n=normSafe(q);return !!n&&SF_ART.test(n)&&!SF_PHOTO_INTENT.test(n);}"
            + "function isQBlocked(q){var n=normSafe(q);if(!n)return false;if(SF_HARD.test(n))return true;if(SF_NUDE.test(n))return!(SF_ART.test(n)&&!SF_PHOTO_INTENT.test(n));return false;}"
            + "function wmSafeQ(q){return isArtQ(q)?(q+' -pornography -porno -nsfw -hentai -onlyfans -playboy -fkk -naturism'):(q+' -nudity -nude -naked -erotic -erotica -topless -naturism -nudism -pornography -boudoir -fkk');}"
            + "function isUnsafeCand(c){var n=normSafe([c.title,c.url,c.sourceUrl,c.creator,c.categories,c.description,c.objectName,c.medium,(c.tags||[]).join(' ')].filter(Boolean).join(' '));if(!n)return false;if(SF_HARD.test(n))return true;if(!SF_NUDE.test(n))return false;if(SF_PHOTO.test(n))return true;var isMus=c.sourceName==='Cleveland Museum'||c.sourceName==='Art Institute of Chicago';if(isMus){var mn=normSafe(c.medium);if(mn&&/\\\\b(photo|photograph|gelatin|silver print|c print|chromogenic|daguerreotype|albumen|tintype|ambrotype)\\\\b/i.test(mn))return true;return false;}return !SF_ART.test(n);}"
            + "function normLic(raw){var l=cleanTxt(raw,40).toLowerCase();if(!l||/\\\\b(nc|nd|non-commercial|noncommercial|no-derivatives|all rights reserved|fair use|non-free|restricted)\\\\b/.test(l)||(l.indexOf('copyrighted')>=0&&l.indexOf('copyrighted free use')<0))return null;if(l.indexOf('cc0')>=0)return 'CC0';if(l.indexOf('public domain')>=0||l==='pd'||l==='pdm'||l.indexOf('no known copyright')>=0)return 'Public Domain';if(/cc[\\\\s-]*by/.test(l))return cleanTxt(raw,24);if(l.indexOf('gfdl')>=0)return 'GFDL';return null;}"
            + "function updateSendBtn(){var n=Object.keys(sel).filter(function(k){return sel[k];}).length;btnSend.textContent='Send Selected ('+n+')';btnSend.disabled=n===0;}"
            + "function renderGrid(keepScroll){var sy=keepScroll?window.scrollY:0;gridEl.innerHTML='';cntEl.textContent=results.length+' landscape HD results';resCard.style.display=results.length?'block':'none';moreRow.style.display=(results.length&&hasMore)?'flex':'none';results.forEach(function(r){var d=document.createElement('div');d.className='item'+(sel[r.id]?' sel':'');d.innerHTML='<img loading=\\"lazy\\" referrerpolicy=\\"no-referrer\\" alt=\\"\\"><div class=\\"chk\\">'+(sel[r.id]?'✓':'')+'</div><div class=\\"meta\\"><div class=\\"title\\"></div><div class=\\"sub\\"></div></div>';var im=d.querySelector('img');im.onerror=function(){if(r.url&&r.previewUrl&&r.previewUrl.indexOf('data:')!==0&&im.dataset.fb!=='1'&&im.src!==r.url){im.dataset.fb='1';im.src=r.url;}else{im.style.opacity='0.15';}};im.src=r.previewUrl;d.querySelector('.title').textContent=r.title;d.querySelector('.sub').textContent=r.sourceName+' · '+r.width+'×'+r.height+' · '+r.licenseLabel;d.onclick=function(){sel[r.id]=!sel[r.id];renderGrid(true);};gridEl.appendChild(d);});updateSendBtn();if(keepScroll)window.scrollTo(0,sy);}"
            + "btnAll.onclick=function(){var allSel=results.length>0&&results.every(function(r){return sel[r.id];});results.forEach(function(r){sel[r.id]=!allSel;});renderGrid(true);};"
            + "document.getElementById('btnTv').onclick=function(){var q=cleanTxt(qEl.value,100);if(!q){msg('Enter search keywords first.','err');return;}if(!selSrc.length){msg('Select at least one image source first.','err');return;}if(isQBlocked(q)){msg('No landscape HD matches (1280×720+ at 16:9) found. Try broader keywords.','err');return;}msg('Sending query to TV...');fetch(PATH,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:'query',query:q,album:cleanTxt(albEl.value,48),weatherTags:wTags,sources:selSrc})}).then(function(r){return r.json().catch(function(){return{};}).then(function(d){return{ok:r.ok,status:r.status,d:d};});}).then(function(res){if(res.ok&&res.d&&res.d.ok){msg('Sent! Results are loading on your TV — send another query or close on TV when done.','ok');}else if(res.status===403||res.status===404||res.status===410){msg('TV QR dialog was closed. Open QR on TV again if needed.','err');}else{msg((res.d&&res.d.error)||'Failed to send.','err');}}).catch(function(){msg('Connection lost or TV dialog closed. Check Wi-Fi.','err');});};"
            + "function wmThumb960(raw){var ix=raw.lastIndexOf('/');if(ix<0)return raw;var fn=raw.slice(ix+1).replace(/^[0-9]+px-/,'960px-');return raw.slice(0,ix+1)+fn;}"
            + "function searchWm(q,pg){var off=Math.max(0,pg-1)*24;var u='https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch='+encodeURIComponent(wmSafeQ(q)+' filetype:bitmap filew:>1279')+'&gsrnamespace=6&gsrlimit=24&gsroffset='+off+'&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1920&format=json&origin=*';return fetch(u).then(function(r){return r.json();}).then(function(d){var o=[];Object.values((d&&d.query&&d.query.pages)||{}).forEach(function(p){var info=p.imageinfo&&p.imageinfo[0];if(!info||!isWide(info.width,info.height))return;if(info.mime!=='image/jpeg'&&info.mime!=='image/webp'&&info.mime!=='image/png')return;var lic=normLic(info.extmetadata&&info.extmetadata.LicenseShortName&&info.extmetadata.LicenseShortName.value);if(!lic)return;var raw=httpsUrl((info.thumburl||info.url||'').split('?')[0]);if(!raw)return;var t=cleanTxt(p.title.replace(/^File:/,'').replace(/[.][^.]+$/,'').replace(/_/g,' '),80);if(!t)return;var cr=cleanTxt(info.extmetadata&&info.extmetadata.Artist&&info.extmetadata.Artist.value,64)||'Wikimedia Commons';var sr=info.descriptionurl||raw;if(isUnsafeCand({title:t,url:raw,sourceUrl:sr,creator:cr,sourceName:'Wikimedia Commons',categories:info.extmetadata&&info.extmetadata.Categories&&info.extmetadata.Categories.value,description:info.extmetadata&&info.extmetadata.ImageDescription&&info.extmetadata.ImageDescription.value,objectName:info.extmetadata&&info.extmetadata.ObjectName&&info.extmetadata.ObjectName.value}))return;o.push({id:'wm-'+p.pageid,title:t,creator:cr,licenseLabel:lic,url:raw,previewUrl:raw.indexOf('/thumb/')>=0?wmThumb960(raw):raw,sourceUrl:sr,width:Math.min(info.width,1920),height:Math.round((Math.min(info.width,1920)*info.height)/info.width),sourceName:'Wikimedia Commons'});});return o;}).catch(function(){return [];});}"
            + "function searchOv(q,pg){var u='https://api.openverse.org/v1/images/?q='+encodeURIComponent(q)+'&size=large&license=cc0,pdm,by,by-sa&page='+pg+'&page_size=28&mature=false';return fetch(u).then(function(r){return r.json();}).then(function(d){var o=[];(d&&d.results||[]).forEach(function(e){if(!e||!e.url||!isWide(e.width,e.height))return;var lic=normLic((e.license||'')+' '+(e.license_version||''));if(!lic)return;var t=cleanTxt(e.title,80)||'Openverse Image',cr=cleanTxt(e.creator,64)||'Openverse Contributor',sr=e.foreign_landing_url||e.url;var tgs=Array.isArray(e.tags)?e.tags.map(function(x){return x&&x.name||'';}).filter(Boolean):[];if(isUnsafeCand({title:t,url:e.url,sourceUrl:sr,creator:cr,sourceName:'Openverse',tags:tgs}))return;o.push({id:'ov-'+e.id,title:t,creator:cr,licenseLabel:lic,url:e.url,previewUrl:e.thumbnail||e.url,sourceUrl:sr,width:e.width,height:e.height,sourceName:'Openverse'});});return o;}).catch(function(){return [];});}"
            + "function searchCma(q,pg){var sk=Math.max(0,pg-1)*24;var u='https://openaccess-api.clevelandart.org/api/artworks/?has_image=1&cc0=1&q='+encodeURIComponent(q)+'&skip='+sk+'&limit=24';return fetch(u).then(function(r){return r.json();}).then(function(d){var o=[];(d&&d.data||[]).forEach(function(a){var img=a.images&&(a.images.print||a.images.web);var web=a.images&&a.images.web;if(!img||!img.url||!isWide(Number(img.width),Number(img.height)))return;var t=cleanTxt(a.title,80)||'Artwork',cr=cleanTxt(a.creators&&a.creators[0]&&a.creators[0].description,64)||'Cleveland Museum of Art',ur=httpsUrl(img.url),sr=a.url||('https://www.clevelandart.org/art/'+a.id),md=[a.type,a.technique,a.department].filter(Boolean).join(' ');if(isUnsafeCand({title:t,url:ur,sourceUrl:sr,creator:cr,sourceName:'Cleveland Museum',medium:md}))return;o.push({id:'cma-'+a.id,title:t,creator:cr,licenseLabel:'CC0',url:ur,previewUrl:httpsUrl((web&&web.url)||img.url),sourceUrl:sr,width:Number(img.width),height:Number(img.height),sourceName:'Cleveland Museum'});});return o;}).catch(function(){return [];});}"
            + "function searchArtic(q,pg){var off=Math.max(0,pg-1)*20;function wmArticFb(){var qt=String.fromCharCode(34);var wu='https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch='+encodeURIComponent(qt+'Art Institute of Chicago'+qt+' '+wmSafeQ(q)+' filetype:bitmap filew:>1279')+'&gsrnamespace=6&gsrlimit=20&gsroffset='+off+'&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=1920&format=json&origin=*';return fetch(wu).then(function(r){return r.json();}).then(function(d){var o=[];Object.values((d&&d.query&&d.query.pages)||{}).forEach(function(p){var info=p.imageinfo&&p.imageinfo[0];if(!info||!isWide(info.width,info.height))return;if(info.mime!=='image/jpeg'&&info.mime!=='image/webp'&&info.mime!=='image/png')return;var lic=normLic(info.extmetadata&&info.extmetadata.LicenseShortName&&info.extmetadata.LicenseShortName.value);if(!lic)return;var raw=httpsUrl((info.thumburl||info.url||'').split('?')[0]);if(!raw)return;var t=cleanTxt(p.title.replace(/^File:/,'').replace(/[.][^.]+$/,'').replace(/_/g,' '),80);if(!t||/\\\\b(building exterior|entrance hall|gallery view|staircase|street view|plaque|museum sign)\\\\b/i.test(t))return;var cr=cleanTxt(info.extmetadata&&info.extmetadata.Artist&&info.extmetadata.Artist.value,64)||'Art Institute of Chicago';var sr=info.descriptionurl||raw;if(isUnsafeCand({title:t,url:raw,sourceUrl:sr,creator:cr,sourceName:'Art Institute of Chicago',categories:info.extmetadata&&info.extmetadata.Categories&&info.extmetadata.Categories.value,description:info.extmetadata&&info.extmetadata.ImageDescription&&info.extmetadata.ImageDescription.value,objectName:info.extmetadata&&info.extmetadata.ObjectName&&info.extmetadata.ObjectName.value}))return;o.push({id:'artic-wm-'+p.pageid,title:t,creator:cr,licenseLabel:lic,url:raw,previewUrl:raw.indexOf('/thumb/')>=0?wmThumb960(raw):raw,sourceUrl:sr,width:Math.min(info.width,1920),height:Math.round((Math.min(info.width,1920)*info.height)/info.width),sourceName:'Art Institute of Chicago'});});return o;}).catch(function(){return [];});}var u='https://api.artic.edu/api/v1/artworks/search?q='+encodeURIComponent(q)+'&query%5Bterm%5D%5Bis_public_domain%5D=true&page='+pg+'&limit=24&fields=id,title,artist_display,image_id,thumbnail,artwork_type_title,medium_display';return fetch(u).then(function(r){if(!r.ok)throw new Error('http');return r.json();}).then(function(d){var rawB=(d&&d.config&&d.config.iiif_url)||'https://www.artic.edu/iiif/2';var b=rawB.replace(new RegExp('/+$'),'');var o=[];(d&&d.data||[]).forEach(function(a){var t=a.thumbnail;if(!a.image_id||!t||!isWide(Number(t.width),Number(t.height)))return;var origW=Number(t.width),origH=Number(t.height),w=origW>=1686?1686:origW,h=Math.round((w*origH)/origW),seg=origW>=1686?'1686,':'full',ur=b+'/'+encodeURIComponent(a.image_id)+'/full/'+seg+'/0/default.jpg',sr='https://www.artic.edu/artworks/'+a.id,tt=cleanTxt(a.title,80)||'Artwork',cr=cleanTxt(String(a.artist_display||'').split(String.fromCharCode(10))[0],64)||'Art Institute of Chicago',md=[a.artwork_type_title,a.medium_display].filter(Boolean).join(' ');if(isUnsafeCand({title:tt,url:ur,sourceUrl:sr,creator:cr,sourceName:'Art Institute of Chicago',medium:md}))return;o.push({id:'artic-'+a.id,title:tt,creator:cr,licenseLabel:'CC0',url:ur,previewUrl:b+'/'+encodeURIComponent(a.image_id)+'/full/843,/0/default.jpg',sourceUrl:sr,width:w,height:h,sourceName:'Art Institute of Chicago'});});if(!o.length)return wmArticFb();return probeImg(o[0].previewUrl).then(function(dm){return dm&&dm.w>0?o:wmArticFb();});}).catch(function(){return wmArticFb();});}"
            + "function probeImg(u){return new Promise(function(res){var i=new Image();i.referrerPolicy='no-referrer';var t=setTimeout(function(){res(null);},4000);i.onload=function(){clearTimeout(t);res(i.naturalWidth>0?{w:i.naturalWidth,h:i.naturalHeight}:null);};i.onerror=function(){clearTimeout(t);res(null);};i.src=u;});}"
            + "function searchNasa(q,pg){var u='https://images-api.nasa.gov/search?q='+encodeURIComponent(q)+'&media_type=image&page='+pg+'&page_size=6';return fetch(u).then(function(r){return r.json();}).then(function(d){var items=((d&&d.collection&&d.collection.items)||[]).slice(0,6);return Promise.all(items.map(function(e){var m=e&&e.data&&e.data[0],lk=(e&&e.links||[]).find(function(l){return l.render==='image';});if(!m||!m.nasa_id||!m.title||!lk||!lk.href)return Promise.resolve(null);var th=httpsUrl(lk.href),lg=th.replace(/~thumb([.][a-z0-9]+)$/i,'~large$1'),sr='https://images.nasa.gov/details/'+encodeURIComponent(m.nasa_id),tt=cleanTxt(m.title,80)||'NASA Archive Image',cr=cleanTxt(m.center?'NASA · '+m.center:'NASA Image Archive',64);if(isUnsafeCand({title:tt,url:lg,sourceUrl:sr,creator:cr,sourceName:'NASA Archive',description:m.description,tags:Array.isArray(m.keywords)?m.keywords:[]}))return Promise.resolve(null);return probeImg(lg).then(function(dm){if(!dm||!isWide(dm.w,dm.h))return null;return{id:'nasa-'+m.nasa_id,title:tt,creator:cr,licenseLabel:'Public Domain',url:lg,previewUrl:th,sourceUrl:sr,width:dm.w,height:dm.h,sourceName:'NASA Archive'};});})).then(function(ls){return ls.filter(Boolean);});}).catch(function(){return [];});}"
            + "function isPhHd(w,h){if(!(w>=1920&&h>=1080))return false;var r=w/h;if(r<1.25||r>2.45)return false;return Math.min(h,Math.round(w*9/16))>=1080;}"
            + "function phValidEqui(w,h){if(!(w>=7680&&h>=3840))return false;var r=w/h;return r>=1.85&&r<=2.15;}"
            + "function phSof(u){return new Promise(function(res){var ac=typeof AbortController!=='undefined'?new AbortController():null,tm=setTimeout(function(){if(ac)ac.abort();res(null);},5000);fetch(u,{headers:{Range:'bytes=0-131071'},signal:ac?ac.signal:undefined}).then(function(r){if(!r.ok)throw new Error('x');return r.arrayBuffer();}).then(function(buf){clearTimeout(tm);var b=new Uint8Array(buf);if(b.length<24||b[0]!==255||b[1]!==216){res(null);return;}var i=2;while(i+9<b.length){if(b[i]!==255){i++;continue;}while(i<b.length&&b[i]===255)i++;if(i>=b.length)break;var mk=b[i++];if(mk===216||mk===217||mk===0||(mk>=208&&mk<=215))continue;if(i+1>=b.length)break;var ln=(b[i]<<8)|b[i+1];if(ln<2)break;var sof=(mk>=192&&mk<=195)||(mk>=197&&mk<=199)||(mk>=201&&mk<=203)||(mk>=205&&mk<=207);if(sof&&i+6<b.length){var hh=(b[i+3]<<8)|b[i+4],ww=(b[i+5]<<8)|b[i+6];res(ww>0&&hh>0?{w:ww,h:hh}:null);return;}i+=ln;}res(null);}).catch(function(){clearTimeout(tm);res(null);});});}"
            + "function phCrop(u){return phSof(u).then(function(dm){if(dm&&!phValidEqui(dm.w,dm.h))return null;return new Promise(function(res){var im=new Image();im.crossOrigin='anonymous';im.referrerPolicy='no-referrer';var tm=setTimeout(function(){res(null);},22000);im.onload=function(){clearTimeout(tm);var iw=im.naturalWidth,ih=im.naturalHeight;if(!phValidEqui(iw,ih)){res(null);return;}try{var y0=Math.floor(ih*0.18),y1=Math.ceil(ih*0.74),sh=y1-y0,sw=Math.min(iw,2048);var sc=document.createElement('canvas');sc.width=sw;sc.height=Math.max(120,Math.round(sh*(sw/iw)));var sx=sc.getContext('2d');if(!sx){res(null);return;}sx.drawImage(im,0,y0,iw,sh,0,0,sc.width,sc.height);var sd=sx.getImageData(0,0,sc.width,sc.height).data,stH=sc.height,stW=sc.width,pi=Math.PI;var bYaw=0,bPitch=(4*pi)/180,bSc=-1e9;for(var k=0;k<8;k++){var yw=(k/8)*2*pi,hf=(92*pi)/180,vf=2*Math.atan(Math.tan(hf/2)*(9/16)),tx=Math.tan(hf/2),ty=Math.tan(vf/2);var lSum=0,eSum=0,satS=0,glr=0,gSum=0,sSum=0,nP=0;for(var row=0;row<18;row++){var v=(row+0.5)/18,yy=(1-2*v)*ty;for(var col=0;col<32;col++){var uu=(2*((col+0.5)/32)-1)*tx,dd=Math.sqrt(1+uu*uu+yy*yy);var ph=Math.asin(Math.max(-1,Math.min(1,(yy*Math.cos(4*pi/180)+Math.sin(4*pi/180))/dd)));var lm=yw+Math.atan2(uu,Math.cos(4*pi/180)-yy*Math.sin(4*pi/180));var fx=(((lm%(2*pi))+2*pi)%(2*pi))/(2*pi)*stW,fy=(pi/2-ph)/pi*ih-y0;var px=Math.floor(fx)%stW,py=Math.max(0,Math.min(stH-1,Math.round(fy*(stH/sh)))),ix=(py*stW+px)*4;var r=sd[ix],g=sd[ix+1],b=sd[ix+2],lum=0.299*r+0.587*g+0.114*b;var mx=Math.max(r,g,b),mn=Math.min(r,g,b);lSum+=lum;satS+=mx>0?(mx-mn)/mx:0;if(lum>244)glr++;if(v<0.45)sSum+=lum;else gSum+=lum;if(col>0){var pxx=(px-1+stW)%stW,pix=(py*stW+pxx)*4;eSum+=Math.abs(lum-(0.299*sd[pix]+0.587*sd[pix+1]+0.114*sd[pix+2]));}nP++;}}var glR=glr/nP,mLum=lSum/nP,score=(eSum/nP)*1.35+(satS/nP)*18-glR*140-(mLum>215?(mLum-215)*0.4:0)-(gSum/nP<16?(16-gSum/nP)*0.5:0);if(score>bSc){bSc=score;bYaw=yw;bPitch=(gSum/(18*32*0.55)<16&&sSum/(18*32*0.45)<42)?(10*pi)/180:(4*pi)/180;}}var oW=384,oH=216,oc=document.createElement('canvas');oc.width=oW;oc.height=oH;var ox=oc.getContext('2d');if(!ox){res(null);return;}var outIm=ox.createImageData(oW,oH),od=outIm.data,thF=Math.tan((92*pi/180)/2),tvF=thF*(oH/oW),sP=Math.sin(bPitch),cP=Math.cos(bPitch);for(var py=0;py<oH;py++){var yc=(1-2*((py+0.5)/oH))*tvF;for(var px=0;px<oW;px++){var xc=(2*((px+0.5)/oW)-1)*thF,dLen=Math.sqrt(1+xc*xc+yc*yc);var ph=Math.asin(Math.max(-1,Math.min(1,(yc*cP+sP)/dLen)));var lm=bYaw+Math.atan2(xc,cP-yc*sP);var su=(((lm%(2*pi))+2*pi)%(2*pi))/(2*pi)*stW,sv=((pi/2-ph)/pi*ih-y0)*(stH/sh);var x0=Math.floor(su)%stW,x1=(x0+1)%stW,y0p=Math.max(0,Math.min(stH-1,Math.floor(sv))),y1p=Math.max(0,Math.min(stH-1,y0p+1)),wx=su-Math.floor(su),wy=sv-Math.floor(sv);var i00=(y0p*stW+x0)*4,i10=(y0p*stW+x1)*4,i01=(y1p*stW+x0)*4,i11=(y1p*stW+x1)*4,oi=(py*oW+px)*4;for(var c=0;c<3;c++){od[oi+c]=Math.round((sd[i00+c]*(1-wx)+sd[i10+c]*wx)*(1-wy)+(sd[i01+c]*(1-wx)+sd[i11+c]*wx)*wy);}od[oi+3]=255;}}ox.putImageData(outIm,0,0);res(oc.toDataURL('image/jpeg',0.86));}catch(e){res(null);}};im.onerror=function(){clearTimeout(tm);res(null);};im.src=u;});});}"
            + "function getPhPlates(n,dp,acc){if(!n||typeof n!=='object'||dp>4||acc.length>=2)return;if(typeof n.url==='string'){if(/[.](jpe?g|webp|png)([?].*)?$/i.test(n.url)&&(!n.size||n.size<=28000000))acc.push(httpsUrl(n.url));return;}Object.keys(n).forEach(function(k){if(!/^(raw|dng|cr2|arw|nef|exr|hdr|zip)$/i.test(k))getPhPlates(n[k],dp+1,acc);});}"
            + "function searchPh(q,pg){var p=window._phCat?Promise.resolve(window._phCat):fetch('https://api.polyhaven.com/assets?type=hdris').then(function(r){return r.json();}).then(function(d){window._phCat=Object.keys(d||{}).map(function(k){return{s:k,m:d[k]};});return window._phCat;});return p.then(function(cat){var toks=q.toLowerCase().split(/[\\\\s,]+/).filter(function(t){return t.length>=2;});if(!toks.length)return[];var allowIn=toks.some(function(t){return/^(indoor|studio|interior|room|loft|warehouse)$/.test(t);});var sc=[];cat.forEach(function(e){var cats=(e.m.categories||[]).map(function(c){return c.toLowerCase();});if(!allowIn&&(cats.indexOf('indoor')>=0||cats.indexOf('studio')>=0))return;if(isUnsafeCand({title:e.m.name||e.s,tags:cats.concat(e.m.tags||[]),sourceName:'Poly Haven'}))return;var hay=(e.s.replace(/_/g,' ')+' '+(e.m.name||'')+' '+cats.join(' ')+' '+(e.m.tags||[]).join(' ')).toLowerCase();var h=0;toks.forEach(function(t){if(hay.indexOf(t)>=0)h++;});if(h>0)sc.push({s:e.s,m:e.m,sc:h*10+(e.m.backplates?1.5:0)});});sc.sort(function(a,b){return b.sc-a.sc;});var stIdx=Math.max(0,pg-1)*6;var sl=sc.slice(stIdx,stIdx+6);if(!sl.length)return[];return Promise.all(sl.map(function(it){var s=it.s,m=it.m,auth=Object.keys(m.authors||{}).slice(0,2).join(', ');var cr=cleanTxt((auth?auth+' · ':'')+'Poly Haven',64);var sr='https://polyhaven.com/a/'+encodeURIComponent(s);return fetch('https://api.polyhaven.com/files/'+encodeURIComponent(s)).then(function(r){return r.json();}).then(function(f){var ps=[];if(f&&f.backplates)getPhPlates(f.backplates,0,ps);var tmO=f&&f.tonemapped;var tu=(tmO&&typeof tmO.url==='string'&&(!tmO.size||tmO.size<=28000000))?httpsUrl(tmO.url):'';return{s:s,m:m,cr:cr,sr:sr,ps:ps,tu:tu};}).catch(function(){return null;});})).then(function(metas){var out=[],panoCand=[];return Promise.all(metas.filter(Boolean).map(function(mt){if(mt.ps.length){return Promise.all(mt.ps.map(function(u,ix){return probeImg(u).then(function(dm){if(dm&&isPhHd(dm.w,dm.h))out.push({id:'ph-'+mt.s+'-bp-'+ix,title:cleanTxt(mt.m.name||mt.s,68)+' (Backplate)',creator:mt.cr,licenseLabel:'CC0',url:u,previewUrl:u,sourceUrl:mt.sr,width:dm.w,height:dm.h,sourceName:'Poly Haven'});});}));}if(mt.tu&&panoCand.length<3)panoCand.push(mt);return Promise.resolve();})).then(function(){var ch=Promise.resolve();panoCand.forEach(function(mt){ch=ch.then(function(){return phCrop(mt.tu).then(function(pv){if(pv)out.push({id:'ph-'+mt.s,title:cleanTxt(mt.m.name||mt.s,72),creator:mt.cr,licenseLabel:'CC0',url:mt.tu,previewUrl:pv,sourceUrl:mt.sr,width:1920,height:1080,sourceName:'Poly Haven'});});});});return ch.then(function(){return out;});});});}).catch(function(){return [];});}"
            + "function runSearch(q,pg,append,srcs){var tasks=[];if(srcs.indexOf('Wikimedia Commons')>=0)tasks.push(searchWm(q,pg));if(srcs.indexOf('Openverse')>=0)tasks.push(searchOv(q,pg));if(srcs.indexOf('Poly Haven')>=0)tasks.push(searchPh(q,pg));if(srcs.indexOf('NASA Archive')>=0)tasks.push(searchNasa(q,pg));if(srcs.indexOf('Cleveland Museum')>=0)tasks.push(searchCma(q,pg));if(srcs.indexOf('Art Institute of Chicago')>=0)tasks.push(searchArtic(q,pg));Promise.all(tasks).then(function(parts){var seen={},ids={};if(append){results.forEach(function(r){seen[r.url]=true;ids[r.id]=true;});}var fresh=[];var maxL=Math.max.apply(null,parts.map(function(p){return p.length;}).concat([0]));for(var i=0;i<maxL;i++){for(var j=0;j<parts.length;j++){var it=parts[j][i];if(it&&!seen[it.url]&&!ids[it.id]){seen[it.url]=true;ids[it.id]=true;fresh.push(it);if(fresh.length>=44)break;}}if(fresh.length>=44)break;}loadingMore=false;btnMore.disabled=false;btnMore.textContent='More Results';if(append){if(fresh.length){results=results.concat(fresh);curPage=pg;hasMore=true;msg('Added '+fresh.length+' more ('+results.length+' total). Existing ticks kept.','');}else{hasMore=false;msg('Showing all '+results.length+' matching landscape HD images.','');}}else{results=fresh;curPage=1;hasMore=results.length>0;msg(results.length?'Tick images to import, or tap More Results below.':'No landscape HD matches (1280×720+ at 16:9) found. Try broader keywords.',results.length?'':'err');}renderGrid(append);}).catch(function(){loadingMore=false;btnMore.disabled=false;btnMore.textContent='More Results';msg('Search failed. Check your connection and try again.','err');});}"
            + "document.getElementById('btnPhone').onclick=function(){var q=cleanTxt(qEl.value,100);if(!q){msg('Enter search keywords first.','err');return;}if(!selSrc.length){msg('Select at least one image source first.','err');return;}curQuery=q;curSources=selSrc.slice();curPage=1;hasMore=false;loadingMore=false;sel={};results=[];renderGrid(false);if(isQBlocked(q)){msg('No landscape HD matches (1280×720+ at 16:9) found. Try broader keywords.','err');return;}msg('Searching selected archives...');runSearch(q,1,false,curSources);};"
            + "btnMore.onclick=function(){if(!curQuery||!curSources.length||loadingMore||!hasMore)return;loadingMore=true;btnMore.disabled=true;btnMore.textContent='Loading More...';msg('Loading more results...');runSearch(curQuery,curPage+1,true,curSources);};"
            + "btnSend.onclick=function(){var picked=results.filter(function(r){return sel[r.id];});if(!picked.length)return;btnSend.disabled=true;msg('Importing '+picked.length+' images to TV...');fetch(PATH,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:'batch',album:cleanTxt(albEl.value,48),weatherTags:wTags,items:picked})}).then(function(r){return r.json().catch(function(){return{};}).then(function(d){return{ok:r.ok,status:r.status,d:d};});}).then(function(res){if(res.ok&&res.d&&res.d.ok){sel={};renderGrid(true);msg('Added '+picked.length+' image'+(picked.length===1?'':'s')+' to your TV! Pick more or close on TV when done.','ok');}else if(res.status===403||res.status===404||res.status===410){btnSend.disabled=false;msg('TV QR dialog was closed. Open QR on TV again if needed.','err');}else{btnSend.disabled=false;msg((res.d&&res.d.error)||'Failed to import.','err');}}).catch(function(){btnSend.disabled=false;msg('Connection lost or TV dialog closed. Check Wi-Fi.','err');});};"
            + "</script></body></html>";
    }

    private void handleQrImageSearchClient(Socket client, ServerSocket expectedSocket, String expectedToken, String defaultAlbum, String defaultQuery, String defaultSourcesJs) {
        try {
            client.setSoTimeout(30000);
            InputStream rawIn = new BufferedInputStream(client.getInputStream());
            OutputStream out = client.getOutputStream();

            ByteArrayOutputStream headerBuf = new ByteArrayOutputStream();
            int b;
            int headerLimit = 8192;
            boolean headersEnded = false;
            while (headerBuf.size() < headerLimit && (b = rawIn.read()) != -1) {
                headerBuf.write(b);
                int sz = headerBuf.size();
                byte[] arr = headerBuf.toByteArray();
                if (sz >= 4 && arr[sz - 4] == '\\r' && arr[sz - 3] == '\\n' && arr[sz - 2] == '\\r' && arr[sz - 1] == '\\n') {
                    headersEnded = true;
                    break;
                }
            }
            if (!headersEnded) {
                writeHttpResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Malformed request");
                return;
            }

            String headerText = new String(headerBuf.toByteArray(), StandardCharsets.ISO_8859_1);
            String[] lines = headerText.split("\\r\\n");
            if (lines.length == 0) {
                writeHttpResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Bad request");
                return;
            }
            String[] reqParts = lines[0].split(" ");
            if (reqParts.length < 2) {
                writeHttpResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Bad request line");
                return;
            }
            String method = reqParts[0].toUpperCase(Locale.US);
            String rawPath = reqParts[1];
            int qIdx = rawPath.indexOf('?');
            String path = qIdx >= 0 ? rawPath.substring(0, qIdx) : rawPath;

            String expectedPath = "/s/" + expectedToken;
            if (!expectedPath.equals(path)) {
                writeHttpResponse(out, 403, "Forbidden", "text/plain; charset=utf-8", "Invalid or expired QR search session.");
                return;
            }

            if ("GET".equals(method)) {
                synchronized (qrLock) {
                    if (qrServerSocket != expectedSocket) {
                        writeHttpResponse(out, 410, "Gone", "text/plain; charset=utf-8", "TV QR dialog was closed.");
                        return;
                    }
                }
                writeHttpResponse(out, 200, "OK", "text/html; charset=utf-8", buildQrImageSearchHtml(expectedToken, defaultAlbum, defaultQuery, defaultSourcesJs));
                return;
            }

            if (!"POST".equals(method)) {
                writeHttpResponse(out, 405, "Method Not Allowed", "text/plain; charset=utf-8", "Method not allowed");
                return;
            }

            int contentLength = 0;
            String expectHeader = "";
            for (int i = 1; i < lines.length; i++) {
                int colon = lines[i].indexOf(':');
                if (colon <= 0) continue;
                String hName = lines[i].substring(0, colon).trim().toLowerCase(Locale.US);
                String hVal = lines[i].substring(colon + 1).trim();
                if ("content-length".equals(hName)) {
                    try {
                        contentLength = Integer.parseInt(hVal);
                    } catch (NumberFormatException ignored) {
                        contentLength = -1;
                    }
                } else if ("expect".equals(hName)) {
                    expectHeader = hVal;
                }
            }

            if ("100-continue".equalsIgnoreCase(expectHeader)) {
                out.write("HTTP/1.1 100 Continue\\r\\n\\r\\n".getBytes(StandardCharsets.US_ASCII));
                out.flush();
            }

            if (contentLength <= 0 || contentLength > 262144) {
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"Invalid payload size.\\"}");
                return;
            }

            byte[] bodyBytes = new byte[contentLength];
            int readTotal = 0;
            while (readTotal < contentLength) {
                int r = rawIn.read(bodyBytes, readTotal, contentLength - readTotal);
                if (r == -1) break;
                readTotal += r;
            }
            String bodyStr = new String(bodyBytes, 0, readTotal, StandardCharsets.UTF_8);

            JSONObject obj = new JSONObject(bodyStr);
            String mode = obj.optString("mode", "query");
            String album = sanitizeUploadMetaText(obj.optString("album", defaultAlbum), 48);

            JSArray cleanWeatherTags = new JSArray();
            JSONArray rawTags = obj.optJSONArray("weatherTags");
            if (rawTags != null) {
                for (int i = 0; i < rawTags.length(); i++) {
                    String wt = sanitizeWeatherTagCode(rawTags.optString(i, ""));
                    if (wt != null) {
                        cleanWeatherTags.put(wt);
                    }
                }
            }
            if (cleanWeatherTags.length() == 0) {
                cleanWeatherTags.put("none");
            }

            JSObject eventData = new JSObject();
            eventData.put("token", expectedToken);
            eventData.put("album", album);
            eventData.put("weatherTags", cleanWeatherTags);

            if ("batch".equals(mode)) {
                JSONArray rawItems = obj.optJSONArray("items");
                if (rawItems == null || rawItems.length() == 0) {
                    writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"Select at least one valid image.\\"}");
                    return;
                }
                JSArray cleanItems = new JSArray();
                int limit = Math.min(rawItems.length(), 96);
                for (int i = 0; i < limit; i++) {
                    JSONObject item = rawItems.optJSONObject(i);
                    if (item == null) continue;
                    String url = item.optString("url", "").trim();
                    if (!isSafeRemoteHttpUrl(url)) continue;
                    String urlLower = url.toLowerCase(Locale.US);
                    if (urlLower.contains("cdn.polyhaven.com/asset_img/primary/") || urlLower.contains("cdn.polyhaven.com/asset_img/thumbs/")) continue;
                    String srcUrl = item.optString("sourceUrl", "").trim();
                    if (!isSafeRemoteHttpUrl(srcUrl)) srcUrl = url;
                    String title = sanitizeUploadMetaText(item.optString("title", "Custom Backdrop"), 80);
                    String creator = sanitizeUploadMetaText(item.optString("creator", "Web Image"), 64);
                    String lic = sanitizeUploadMetaText(item.optString("licenseLabel", ""), 24);
                    if (isUnsafeQrCandidate(title, url, srcUrl, creator)) continue;
                    JSObject cleanObj = new JSObject();
                    cleanObj.put("url", url);
                    cleanObj.put("sourceUrl", srcUrl);
                    cleanObj.put("title", title.isEmpty() ? "Custom Backdrop" : title);
                    cleanObj.put("creator", creator.isEmpty() ? "Web Image" : creator);
                    if (!lic.isEmpty()) cleanObj.put("licenseLabel", lic);
                    cleanItems.put(cleanObj);
                }
                if (cleanItems.length() == 0) {
                    writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"No valid landscape images found.\\"}");
                    return;
                }
                eventData.put("mode", "batch");
                eventData.put("items", cleanItems);
            } else {
                String cleanQuery = sanitizeUploadMetaText(obj.optString("query", ""), 100);
                if (cleanQuery.isEmpty()) {
                    writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"Enter search keywords.\\"}");
                    return;
                }
                if (isUnsafeQrQuery(cleanQuery)) {
                    writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"No landscape HD matches (1280×720+ at 16:9) found. Try broader keywords.\\"}");
                    return;
                }
                eventData.put("mode", "query");
                eventData.put("query", cleanQuery);
                JSArray cleanSources = new JSArray();
                JSONArray rawSources = obj.optJSONArray("sources");
                if (rawSources != null) {
                    for (int i = 0; i < rawSources.length(); i++) {
                        String sn = sanitizeSearchSourceName(rawSources.optString(i, ""));
                        if (sn != null) {
                            cleanSources.put(sn);
                        }
                    }
                }
                if (cleanSources.length() > 0) {
                    eventData.put("sources", cleanSources);
                }
            }

            synchronized (qrLock) {
                if (qrServerSocket != expectedSocket) {
                    writeHttpResponse(out, 410, "Gone", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"TV QR dialog was closed.\\"}");
                    return;
                }
            }

            writeHttpResponse(out, 200, "OK", "application/json; charset=utf-8", "{\\"ok\\":true}");
            notifyListeners("qrImageSearchReceived", eventData);
        } catch (Throwable ignored) {
            // Client timed out or disconnected
        } finally {
            try {
                client.close();
            } catch (Throwable ignored) {
                // Ignore
            }
        }
    }

    @PluginMethod
    public void startQrImageSearchSession(PluginCall call) {
        stopQrPasteInternal();

        final String cleanDefaultAlbum = sanitizeUploadMetaText(call.getString("defaultAlbum", ""), 48);
        final String cleanDefaultQuery = sanitizeUploadMetaText(call.getString("defaultQuery", ""), 100);
        final String cleanDefaultSourcesJs = buildDefaultSourcesJsArray(call.getArray("defaultSources"));

        InetAddress lanAddr = resolveLocalLanIpv4();
        if (lanAddr == null) {
            call.reject("No active Wi-Fi or Ethernet IPv4 address found.");
            return;
        }

        try {
            final ServerSocket server = new ServerSocket(0, 32);
            server.setReuseAddress(true);
            server.setSoTimeout(1500);
            final String token = generateQrToken();
            final int port = server.getLocalPort();
            final String hostIp = lanAddr.getHostAddress();
            final String sessionUrl = "http://" + hostIp + ":" + port + "/s/" + token;

            Thread worker = new Thread(() -> {
                while (!Thread.currentThread().isInterrupted() && !server.isClosed()) {
                    try {
                        final Socket client = server.accept();
                        Thread handler = new Thread(() -> handleQrImageSearchClient(client, server, token, cleanDefaultAlbum, cleanDefaultQuery, cleanDefaultSourcesJs));
                        handler.setDaemon(true);
                        handler.start();
                    } catch (SocketTimeoutException ignored) {
                        // Loop check
                    } catch (Throwable ignored) {
                        break;
                    }
                }
            }, "TvQrImageSearchServer");
            worker.setDaemon(true);

            synchronized (qrLock) {
                qrServerSocket = server;
                qrServerThread = worker;
            }
            acquireQrWifiLock();
            worker.start();

            JSObject res = new JSObject();
            res.put("url", sessionUrl);
            res.put("token", token);
            res.put("ip", hostIp);
            res.put("port", port);
            call.resolve(res);
        } catch (Exception ex) {
            stopQrPasteInternal();
            call.reject("Unable to start local QR search server", ex);
        }
    }

    @PluginMethod
    public void stopQrImageSearchSession(PluginCall call) {
        stopQrPasteInternal();
        call.resolve();
    }

    private File getQrManageThumbsDir() {
        File dir = new File(getContext().getCacheDir(), "qr_manage_thumbs");
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return dir;
    }

    private void cleanupQrManageThumbs() {
        try {
            File dir = new File(getContext().getCacheDir(), "qr_manage_thumbs");
            if (!dir.exists() || !dir.isDirectory()) return;
            File[] files = dir.listFiles();
            if (files == null) return;
            for (File f : files) {
                if (f != null && f.isFile()) {
                    f.delete();
                }
            }
        } catch (Throwable ignored) {
            // Ignore cleanup errors
        }
    }

    private boolean isSafeQrThumbKey(String raw) {
        if (raw == null || raw.isEmpty() || raw.length() > 64) return false;
        for (int i = 0; i < raw.length(); i++) {
            char c = raw.charAt(i);
            boolean ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')
                || (c >= '0' && c <= '9') || c == '_' || c == '-';
            if (!ok) return false;
        }
        return true;
    }

    private String sanitizeManageId(String raw) {
        if (raw == null) return "";
        String t = raw.trim();
        if (t.isEmpty() || t.length() > 160) return "";
        for (int i = 0; i < t.length(); i++) {
            char c = t.charAt(i);
            if (c < 32 || c == 127) return "";
        }
        return t;
    }

    private String buildQrManageLibraryHtml(String token) {
        String safeBase = "/m/" + escapeHtmlText(token);
        return "<!doctype html><html lang=\\"en\\"><head>"
            + "<meta charset=\\"utf-8\\">"
            + "<meta name=\\"viewport\\" content=\\"width=device-width,initial-scale=1,viewport-fit=cover\\">"
            + "<title>Manage TV Image Library</title>"
            + "<style>"
            + "*{box-sizing:border-box;-webkit-tap-highlight-color:transparent;}"
            + "body{margin:0;background:#07080A;color:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;padding-bottom:84px;}"
            + ".hdr{position:sticky;top:0;z-index:30;min-height:54px;padding:8px 14px;background:rgba(7,8,10,.88);backdrop-filter:blur(16px);border-bottom:1px solid rgba(255,255,255,.12);display:flex;align-items:center;justify-content:space-between;gap:10px;}"
            + ".ht{min-width:0;flex:1;}"
            + ".ht h1{margin:0;font-size:15px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}"
            + ".ht .sub{margin:2px 0 0;font-size:11px;color:rgba(248,250,252,.65);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums;}"
            + ".hbtns{display:flex;align-items:center;gap:6px;flex-shrink:0;}"
            + ".ibtn{min-width:44px;min-height:44px;padding:0 11px;border-radius:12px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.07);color:#F8FAFC;font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px;white-space:nowrap;}"
            + ".ibtn.on{background:#F8FAFC;color:#07080A;border-color:#F8FAFC;}"
            + ".wrap{max-width:1120px;margin:0 auto;padding:12px 14px 20px;}"
            + ".flt{background:#111520;border:1px solid rgba(255,255,255,.12);border-radius:18px;padding:12px;margin-bottom:12px;display:flex;flex-direction:column;gap:8px;}"
            + ".flt.hid{display:none;}"
            + ".fgrid{display:grid;grid-template-columns:1fr;gap:8px;}"
            + "@media(min-width:540px){.fgrid{grid-template-columns:1fr 1fr;}}"
            + ".fld{width:100%;min-height:44px;border-radius:12px;border:1px solid rgba(255,255,255,.16);background:#07080A;color:#F8FAFC;padding:9px 12px;font-size:14px;outline:none;}"
            + ".fld:focus{border-color:rgba(255,255,255,.45);}"
            + ".qrow{display:flex;gap:8px;align-items:center;}"
            + ".stabs{display:flex;gap:6px;overflow-x:auto;padding-bottom:2px;}"
            + ".stab{min-height:44px;padding:0 14px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:rgba(248,250,252,.78);font-size:12px;font-weight:600;white-space:nowrap;cursor:pointer;flex-shrink:0;}"
            + ".stab.on{background:#F8FAFC;color:#07080A;border-color:#F8FAFC;}"
            + ".notice{margin-bottom:12px;padding:11px 14px;border-radius:14px;font-size:13px;line-height:1.4;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05);display:none;}"
            + ".notice.ok{display:block;border-color:rgba(52,211,153,.4);background:rgba(16,185,129,.14);color:#6EE7B7;}"
            + ".notice.err{display:block;border-color:rgba(251,191,36,.4);background:rgba(245,158,11,.14);color:#FCD34D;}"
            + ".grid{display:grid;grid-template-columns:1fr;gap:12px;}"
            + ".grid.cols2{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;}"
            + "@media(min-width:600px){.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;}}"
            + "@media(min-width:960px){.grid{grid-template-columns:repeat(3,minmax(0,1fr));}}"
            + ".card{background:#111520;border:1px solid rgba(255,255,255,.13);border-radius:18px;overflow:hidden;display:flex;flex-direction:column;transition:border-color .15s;}"
            + ".card.c-keep{border-color:rgba(52,211,153,.65);}"
            + ".card.c-del{border-color:rgba(248,113,113,.7);opacity:.86;}"
            + ".card.c-edit{border-color:rgba(96,165,250,.65);}"
            + ".thumb{position:relative;aspect-ratio:16/9;background:#0A0D14;overflow:hidden;}"
            + ".thumb img{width:100%;height:100%;object-fit:cover;display:block;}"
            + ".thumb .fb{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:rgba(248,250,252,.38);font-size:12px;}"
            + ".bdg{position:absolute;top:8px;padding:4px 8px;border-radius:8px;font-size:11px;font-weight:700;box-shadow:0 2px 8px rgba(0,0,0,.45);}"
            + ".bdg.act{left:8px;background:#F8FAFC;color:#07080A;}"
            + ".bdg.kp{right:8px;background:rgba(16,185,129,.92);color:#042016;}"
            + ".bdg.uk{right:8px;background:rgba(245,158,11,.92);color:#1E1302;}"
            + ".bdg.dl{right:8px;background:rgba(239,68,68,.94);color:#FFF;}"
            + ".bdg.ed{right:8px;background:rgba(59,130,246,.94);color:#FFF;}"
            + ".cbody{padding:10px 12px;flex:1;min-width:0;}"
            + ".ctit{font-size:14px;font-weight:600;color:#F8FAFC;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}"
            + ".cmeta{margin-top:3px;font-size:12px;color:rgba(248,250,252,.66);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}"
            + ".cwth{margin-top:2px;font-size:11px;color:rgba(248,250,252,.48);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}"
            + ".cact{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border-top:1px solid rgba(255,255,255,.1);}"
            + ".abtn{min-height:44px;border:none;border-right:1px solid rgba(255,255,255,.1);background:transparent;color:rgba(248,250,252,.82);font-size:12px;font-weight:600;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:4px;padding:0 6px;}"
            + ".abtn:last-child{border-right:none;}"
            + ".abtn.keep-on{background:rgba(16,185,129,.18);color:#6EE7B7;}"
            + ".abtn.keep-un{background:rgba(245,158,11,.16);color:#FCD34D;}"
            + ".abtn.del-on{background:rgba(239,68,68,.24);color:#FCA5A5;}"
            + ".abtn.ed-on{background:rgba(59,130,246,.22);color:#93C5FD;}"
            + ".bar{position:fixed;left:0;right:0;bottom:0;z-index:35;min-height:60px;padding:8px 14px calc(8px + env(safe-area-inset-bottom));background:rgba(17,21,32,.95);backdrop-filter:blur(16px);border-top:1px solid rgba(255,255,255,.16);display:none;align-items:center;justify-content:space-between;gap:10px;}"
            + ".bar.vis{display:flex;}"
            + ".barsum{min-width:0;flex:1;}"
            + ".barsum strong{display:block;font-size:13px;color:#F8FAFC;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}"
            + ".barsum span{display:block;font-size:11px;color:rgba(248,250,252,.65);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}"
            + ".barbtns{display:flex;gap:8px;align-items:center;flex-shrink:0;}"
            + ".clrbtn{min-height:44px;padding:0 12px;border-radius:12px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:rgba(248,250,252,.85);font-size:13px;font-weight:600;cursor:pointer;}"
            + ".revbtn{min-height:44px;padding:0 16px;border-radius:12px;border:none;background:#F8FAFC;color:#07080A;font-size:13px;font-weight:700;cursor:pointer;}"
            + ".sheet-bg{position:fixed;inset:0;z-index:50;background:rgba(0,0,0,.68);backdrop-filter:blur(4px);display:none;align-items:flex-end;justify-content:center;}"
            + ".sheet-bg.open{display:flex;}"
            + ".sheet{width:100%;max-width:560px;max-height:88vh;background:#111520;border-top-left-radius:24px;border-top-right-radius:24px;border:1px solid rgba(255,255,255,.16);display:flex;flex-direction:column;overflow:hidden;}"
            + "@media(min-width:600px){.sheet-bg{align-items:center;padding:16px;}.sheet{border-radius:24px;max-height:82vh;}}"
            + ".handle{width:40px;height:5px;border-radius:999px;background:rgba(255,255,255,.26);margin:10px auto 4px;flex-shrink:0;}"
            + ".shdr{padding:8px 16px 12px;border-bottom:1px solid rgba(255,255,255,.1);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-shrink:0;}"
            + ".shdr h2{margin:0;font-size:16px;font-weight:700;}"
            + ".sbody{padding:14px 16px;overflow-y:auto;flex:1;min-height:0;display:flex;flex-direction:column;gap:12px;}"
            + ".lbl{display:block;font-size:12px;font-weight:600;color:rgba(248,250,252,.68);margin-bottom:5px;}"
            + ".chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;}"
            + ".chip{min-height:44px;padding:0 12px;border-radius:11px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#F8FAFC;font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:5px;}"
            + ".chip.on{background:#F8FAFC;color:#07080A;border-color:#F8FAFC;}"
            + ".sftr{padding:12px 16px calc(12px + env(safe-area-inset-bottom));border-top:1px solid rgba(255,255,255,.1);display:flex;gap:8px;flex-shrink:0;}"
            + ".sftr button{flex:1;min-height:48px;border-radius:12px;font-size:14px;font-weight:700;cursor:pointer;}"
            + ".ssec{background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.1);border-radius:14px;padding:10px 12px;}"
            + ".ssec h3{margin:0 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:rgba(248,250,252,.65);}"
            + ".rrow{display:flex;align-items:center;gap:10px;padding:7px 0;border-bottom:1px solid rgba(255,255,255,.07);}"
            + ".rrow:last-child{border-bottom:none;}"
            + ".rth{width:56px;height:32px;border-radius:7px;object-fit:cover;background:#07080A;flex-shrink:0;}"
            + ".rtxt{min-width:0;flex:1;}"
            + ".rtxt strong{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}"
            + ".rtxt span{display:block;font-size:11px;color:rgba(248,250,252,.64);}"
            + ".empty{border:1px dashed rgba(255,255,255,.18);border-radius:18px;padding:34px 16px;text-align:center;color:rgba(248,250,252,.62);font-size:14px;}"
            + "</style></head><body>"
            + "<div class=\\"hdr\\">"
            + "<div class=\\"ht\\"><h1>TV Image Library</h1><div id=\\"hsub\\" class=\\"sub\\">Loading TV library...</div></div>"
            + "<div class=\\"hbtns\\">"
            + "<button type=\\"button\\" id=\\"bView\\" class=\\"ibtn\\" aria-label=\\"Toggle grid columns\\">1-Up</button>"
            + "<button type=\\"button\\" id=\\"bRef\\" class=\\"ibtn\\" aria-label=\\"Refresh from TV\\">Sync</button>"
            + "<button type=\\"button\\" id=\\"bFlt\\" class=\\"ibtn on\\" aria-label=\\"Toggle filters\\">Filters</button>"
            + "</div></div>"
            + "<div class=\\"wrap\\">"
            + "<div id=\\"fltBox\\" class=\\"flt\\">"
            + "<div class=\\"fgrid\\">"
            + "<select id=\\"catSel\\" class=\\"fld\\" aria-label=\\"Filter by category or album\\"></select>"
            + "<select id=\\"wSel\\" class=\\"fld\\" aria-label=\\"Filter by weather tag\\"></select>"
            + "</div>"
            + "<div class=\\"qrow\\">"
            + "<input id=\\"qInp\\" class=\\"fld\\" type=\\"search\\" placeholder=\\"Search title, album, or creator...\\" aria-label=\\"Search loaded images\\">"
            + "<button type=\\"button\\" id=\\"qClr\\" class=\\"ibtn\\" style=\\"display:none\\">Clear</button>"
            + "</div>"
            + "<div id=\\"stabs\\" class=\\"stabs\\"></div>"
            + "</div>"
            + "<div id=\\"msg\\" class=\\"notice\\"></div>"
            + "<div id=\\"grid\\" class=\\"grid\\"></div>"
            + "</div>"
            + "<div id=\\"bar\\" class=\\"bar\\">"
            + "<div class=\\"barsum\\"><strong id=\\"barT\\">0 changes staged</strong><span id=\\"barS\\">Tap Review & Apply to update your TV</span></div>"
            + "<div class=\\"barbtns\\">"
            + "<button type=\\"button\\" id=\\"bClr\\" class=\\"clrbtn\\">Clear</button>"
            + "<button type=\\"button\\" id=\\"bRev\\" class=\\"revbtn\\">Review & Apply</button>"
            + "</div></div>"
            + "<div id=\\"edSh\\" class=\\"sheet-bg\\" role=\\"dialog\\" aria-modal=\\"true\\">"
            + "<div class=\\"sheet\\"><div class=\\"handle\\"></div>"
            + "<div class=\\"shdr\\"><h2>Edit Image Details</h2><button type=\\"button\\" id=\\"edX\\" class=\\"ibtn\\" aria-label=\\"Close editor\\">Close</button></div>"
            + "<div id=\\"edBody\\" class=\\"sbody\\"></div>"
            + "<div class=\\"sftr\\">"
            + "<button type=\\"button\\" id=\\"edReset\\" class=\\"clrbtn\\">Reset</button>"
            + "<button type=\\"button\\" id=\\"edSave\\" class=\\"revbtn\\">Save Edit</button>"
            + "</div></div></div>"
            + "<div id=\\"revSh\\" class=\\"sheet-bg\\" role=\\"dialog\\" aria-modal=\\"true\\">"
            + "<div class=\\"sheet\\"><div class=\\"handle\\"></div>"
            + "<div class=\\"shdr\\"><h2 id=\\"revTitle\\">Review Changes</h2><button type=\\"button\\" id=\\"revX\\" class=\\"ibtn\\" aria-label=\\"Close review\\">Close</button></div>"
            + "<div id=\\"revBody\\" class=\\"sbody\\"></div>"
            + "<div class=\\"sftr\\">"
            + "<button type=\\"button\\" id=\\"revBack\\" class=\\"clrbtn\\">Keep Editing</button>"
            + "<button type=\\"button\\" id=\\"revGo\\" class=\\"revbtn\\">Apply to TV</button>"
            + "</div></div></div>"
            + "<script>"
            + "var BASE='" + safeBase + "';"
            + "var W_OPTS=[['none','No Tag (All Weather)'],['clear','Clear'],['cloudy','Cloudy'],['rainy','Rainy'],['stormy','Stormy'],['snowy','Snowy'],['foggy','Foggy']];"
            + "var W_LBL={none:'None',clear:'Clear',cloudy:'Cloudy',rainy:'Rainy',stormy:'Stormy',snowy:'Snowy',foggy:'Foggy'};"
            + "var lib={version:0,ackBatchSeq:0,initialCategoryFilter:'all',initialWeatherFilter:'all',activeWeatherTag:'none',namedAlbums:[],categoryOptions:[],items:[]};"
            + "var catF='all',wF='all',statF='all',qF='',initApplied=false,compact2=false,fltOpen=true;"
            + "var stKeep={},stDel={},stEd={},editingId=null,draftEd=null,applying=false;"
            + "var hsub=document.getElementById('hsub'),fltBox=document.getElementById('fltBox'),catSel=document.getElementById('catSel'),wSel=document.getElementById('wSel'),qInp=document.getElementById('qInp'),qClr=document.getElementById('qClr'),stabs=document.getElementById('stabs'),grid=document.getElementById('grid'),msgEl=document.getElementById('msg');"
            + "var bar=document.getElementById('bar'),barT=document.getElementById('barT'),barS=document.getElementById('barS'),bView=document.getElementById('bView'),bFlt=document.getElementById('bFlt'),bRef=document.getElementById('bRef');"
            + "var edSh=document.getElementById('edSh'),edBody=document.getElementById('edBody'),edReset=document.getElementById('edReset'),edSave=document.getElementById('edSave');"
            + "var revSh=document.getElementById('revSh'),revBody=document.getElementById('revBody'),revGo=document.getElementById('revGo');"
            + "function showMsg(t,c){if(!t){msgEl.className='notice';msgEl.textContent='';return;}msgEl.className='notice '+(c||'ok');msgEl.textContent=t;}"
            + "function normAlbKey(a){var s=String(a||'').replace(/\\\\s+/g,' ').trim();return s?s.toLowerCase():'';}"
            + "function cleanTxt(a,m){return String(a||'').replace(/\\\\s+/g,' ').trim().slice(0,m);}"
            + "function getItem(id){return (lib.items||[]).find(function(x){return x.id===id;})||null;}"
            + "function effKept(it){return stKeep[it.id]!==undefined?!!stKeep[it.id]:!!it.locked;}"
            + "function effTitle(it){var e=stEd[it.id];return(e&&e.hasTitle)?e.title:it.title;}"
            + "function effCreator(it){var e=stEd[it.id];return(e&&e.hasCreator)?e.creator:it.creator;}"
            + "function effAlbum(it){var e=stEd[it.id];return(e&&e.hasAlbum)?(e.album||''):(it.album||'');}"
            + "function effTags(it){var e=stEd[it.id];return(e&&e.hasWeatherTags&&e.weatherTags&&e.weatherTags.length)?e.weatherTags:(it.weatherTags&&it.weatherTags.length?it.weatherTags:['none']);}"
            + "function hasPending(it){return stKeep[it.id]!==undefined||!!stDel[it.id]||!!stEd[it.id];}"
            + "function thumbSrc(it){if(!it)return '';if(it.thumbKey)return BASE+'/thumb/'+encodeURIComponent(it.thumbKey);return it.previewUrl||'';}"
            + "function buildAlbums(){var map={};(lib.items||[]).forEach(function(it){if(stDel[it.id])return;var a=cleanTxt(effAlbum(it),48),k=normAlbKey(a);if(!k)return;if(!map[k])map[k]={key:k,label:a,count:0};map[k].count++;});return Object.keys(map).map(function(k){return map[k];}).sort(function(a,b){return a.label.localeCompare(b.label);});}"
            + "function stageCounts(){var kp=0,uk=0,dl=0,ed=0;(lib.items||[]).forEach(function(it){if(stDel[it.id]){dl++;return;}if(stKeep[it.id]===true&&!it.locked)kp++;else if(stKeep[it.id]===false&&it.locked)uk++;if(stEd[it.id])ed++;});return{kp:kp,uk:uk,dl:dl,ed:ed,tot:kp+uk+dl+ed};}"
            + "function renderFilters(){var opts=(lib.categoryOptions||[]).slice();var prevC=catF;catSel.innerHTML='';if(!opts.length){var o0=document.createElement('option');o0.value='all';o0.textContent='All Categories ('+(lib.items||[]).length+')';catSel.appendChild(o0);}else{opts.forEach(function(op){var o=document.createElement('option');o.value=op.value;o.textContent=op.label+' ('+op.count+')';catSel.appendChild(o);});}catF=opts.some(function(o){return o.value===prevC;})?prevC:'all';catSel.value=catF;"
            + "var prevW=wF;wSel.innerHTML='';var wList=[['all','Weather: All']];if(lib.activeWeatherTag&&lib.activeWeatherTag!=='none'){wList.push(['matches-now','Matches Now ('+(W_LBL[lib.activeWeatherTag]||lib.activeWeatherTag)+')']);}W_OPTS.forEach(function(p){wList.push([p[0],'Weather: '+p[1]]);});wList.forEach(function(p){var o=document.createElement('option');o.value=p[0];o.textContent=p[1];wSel.appendChild(o);});wF=wList.some(function(p){return p[0]===prevW;})?prevW:'all';wSel.value=wF;"
            + "var c=stageCounts();var sDefs=[['all','All'],['kept','Kept'],['unkept','Unkept'],['pending','Pending ('+c.tot+')']];stabs.innerHTML='';sDefs.forEach(function(d){var b=document.createElement('button');b.type='button';b.className='stab'+(statF===d[0]?' on':'');b.textContent=d[1];b.onclick=function(){statF=d[0];renderAll();};stabs.appendChild(b);});}"
            + "function filteredItems(){var q=qF.toLowerCase().trim();return (lib.items||[]).filter(function(it){if(catF.indexOf('album:')===0){if(normAlbKey(effAlbum(it))!==catF.slice(6))return false;}else if(catF==='local-album'){if(it.sourceType!=='local-album')return false;}else if(catF==='custom-urls'){if(it.sourceType!=='custom-urls')return false;}else if(catF!=='all'){if(it.sourceType!=='curated'||it.category!==catF)return false;}var tgs=effTags(it);if(wF==='matches-now'){var aw=lib.activeWeatherTag;if(aw&&aw!=='none'&&tgs.indexOf(aw)<0&&tgs.indexOf('none')<0)return false;}else if(wF!=='all'){if(tgs.indexOf(wF)<0)return false;}if(statF==='kept'&&!effKept(it))return false;if(statF==='unkept'&&effKept(it))return false;if(statF==='pending'&&!hasPending(it))return false;if(q){var hay=(effTitle(it)+' '+effCreator(it)+' '+effAlbum(it)+' '+it.categoryLabel).toLowerCase();if(hay.indexOf(q)<0)return false;}return true;});}"
            + "function updateBar(){var c=stageCounts();if(c.tot===0){bar.className='bar';return;}var parts=[];if(c.kp)parts.push(c.kp+' Keep');if(c.uk)parts.push(c.uk+' Unkeep');if(c.dl)parts.push(c.dl+' Delete');if(c.ed)parts.push(c.ed+' Edit');barT.textContent=c.tot+(c.tot===1?' change staged':' changes staged');barS.textContent=parts.join(' · ');bar.className='bar vis';}"
            + "function renderGrid(){var list=filteredItems();hsub.textContent=(lib.items||[]).length+' loaded · '+list.length+' shown';grid.className='grid'+(compact2?' cols2':'');grid.innerHTML='';if(!list.length){var em=document.createElement('div');em.className='empty';em.textContent='No images match these filters.';grid.appendChild(em);return;}"
            + "list.forEach(function(it){var card=document.createElement('div');var isDel=!!stDel[it.id],isEd=!!stEd[it.id],kept=effKept(it),chgKeep=stKeep[it.id]!==undefined;"
            + "card.className='card'+(isDel?' c-del':isEd?' c-edit':kept?' c-keep':'');"
            + "var th=document.createElement('div');th.className='thumb';"
            + "var img=document.createElement('img');img.loading='lazy';img.referrerPolicy='no-referrer';img.alt=effTitle(it);"
            + "var retry=0;img.onerror=function(){if(it.thumbKey&&retry<3){retry++;setTimeout(function(){img.src=thumbSrc(it)+'?t='+Date.now();},900);return;}img.style.display='none';var fb=document.createElement('div');fb.className='fb';fb.textContent='Preview unavailable';th.appendChild(fb);};img.src=thumbSrc(it);th.appendChild(img);"
            + "if(it.isActive){var b1=document.createElement('span');b1.className='bdg act';b1.textContent='Active on TV';th.appendChild(b1);}"
            + "if(isDel){var b2=document.createElement('span');b2.className='bdg dl';b2.textContent='Delete';th.appendChild(b2);}"
            + "else if(isEd){var b3=document.createElement('span');b3.className='bdg ed';b3.textContent='Edited';th.appendChild(b3);}"
            + "else if(kept){var b4=document.createElement('span');b4.className='bdg kp';b4.textContent='Kept';th.appendChild(b4);}"
            + "else if(chgKeep&&!kept){var b5=document.createElement('span');b5.className='bdg uk';b5.textContent='Unkept';th.appendChild(b5);}"
            + "var cb=document.createElement('div');cb.className='cbody';"
            + "var tEl=document.createElement('div');tEl.className='ctit';tEl.textContent=effTitle(it);"
            + "var alb=effAlbum(it),mParts=[it.categoryLabel];if(alb)mParts.push(alb);mParts.push(effCreator(it));"
            + "var mEl=document.createElement('div');mEl.className='cmeta';mEl.textContent=mParts.join(' · ');"
            + "var wEl=document.createElement('div');wEl.className='cwth';wEl.textContent='Weather: '+effTags(it).map(function(t){return W_LBL[t]||t;}).join(', ');"
            + "cb.appendChild(tEl);cb.appendChild(mEl);cb.appendChild(wEl);"
            + "var ca=document.createElement('div');ca.className='cact';"
            + "var bK=document.createElement('button');bK.type='button';bK.className='abtn'+(kept&&!isDel?' keep-on':chgKeep&&!kept?' keep-un':'');bK.textContent=kept&&!isDel?'✓ Kept':(chgKeep&&!kept?'Unkeep':'Keep');"
            + "bK.onclick=function(){delete stDel[it.id];var nextK=!kept;if(nextK===!!it.locked)delete stKeep[it.id];else stKeep[it.id]=nextK;renderAll();};"
            + "var bD=document.createElement('button');bD.type='button';bD.className='abtn'+(isDel?' del-on':'');bD.textContent=isDel?'✓ Delete':'Delete';"
            + "bD.onclick=function(){if(stDel[it.id]){delete stDel[it.id];}else{stDel[it.id]=true;delete stKeep[it.id];}renderAll();};"
            + "var bE=document.createElement('button');bE.type='button';bE.className='abtn'+(isEd?' ed-on':'');bE.textContent=isEd?'✓ Edited':'Edit';"
            + "bE.onclick=function(){openEditSheet(it.id);};"
            + "ca.appendChild(bK);ca.appendChild(bD);ca.appendChild(bE);"
            + "card.appendChild(th);card.appendChild(cb);card.appendChild(ca);grid.appendChild(card);});}"
            + "function renderAll(){renderFilters();renderGrid();updateBar();}"
            + "function openEditSheet(id){var it=getItem(id);if(!it)return;editingId=id;draftEd={title:effTitle(it),creator:effCreator(it),album:effAlbum(it),weatherTags:effTags(it).slice()};renderEditBody(it);edSh.className='sheet-bg open';}"
            + "function closeEditSheet(){edSh.className='sheet-bg';editingId=null;draftEd=null;}"
            + "function renderEditBody(it){edBody.innerHTML='';"
            + "var row=document.createElement('div');row.className='rrow';row.style.borderBottom='none';var im=document.createElement('img');im.className='rth';im.style.width='84px';im.style.height='47px';im.referrerPolicy='no-referrer';im.src=thumbSrc(it);var tx=document.createElement('div');tx.className='rtxt';var s1=document.createElement('strong');s1.textContent=it.title;var s2=document.createElement('span');s2.textContent=it.categoryLabel+(it.isActive?' · Active on TV':'');tx.appendChild(s1);tx.appendChild(s2);row.appendChild(im);row.appendChild(tx);edBody.appendChild(row);"
            + "if(it.editableMeta){"
            + "var d1=document.createElement('div');d1.innerHTML='<label class=\\"lbl\\" for=\\"edT\\">Title</label><input id=\\"edT\\" class=\\"fld\\" maxlength=\\"80\\">';var iT=d1.querySelector('input');iT.value=draftEd.title;iT.oninput=function(){draftEd.title=iT.value;};edBody.appendChild(d1);"
            + "var d2=document.createElement('div');d2.innerHTML='<label class=\\"lbl\\" for=\\"edC\\">Author</label><input id=\\"edC\\" class=\\"fld\\" maxlength=\\"64\\">';var iC=d2.querySelector('input');iC.value=draftEd.creator;iC.oninput=function(){draftEd.creator=iC.value;};edBody.appendChild(d2);"
            + "var d3=document.createElement('div');d3.innerHTML='<label class=\\"lbl\\" for=\\"edA\\">Album (optional)</label><input id=\\"edA\\" class=\\"fld\\" maxlength=\\"48\\" placeholder=\\"e.g. Autumn, Holiday\\">';var iA=d3.querySelector('input');iA.value=draftEd.album;iA.oninput=function(){draftEd.album=iA.value;renderChips();};"
            + "var chWrap=document.createElement('div');chWrap.className='chips';d3.appendChild(chWrap);edBody.appendChild(d3);"
            + "function renderChips(){chWrap.innerHTML='';var albs=buildAlbums();if(cleanTxt(draftEd.album,48)){var cb=document.createElement('button');cb.type='button';cb.className='chip';cb.textContent='Clear Album';cb.onclick=function(){draftEd.album='';iA.value='';renderChips();};chWrap.appendChild(cb);}albs.forEach(function(a){var act=normAlbKey(draftEd.album)===a.key;var b=document.createElement('button');b.type='button';b.className='chip'+(act?' on':'');b.textContent=a.label+' ('+a.count+')';b.onclick=function(){draftEd.album=act?'':a.label;iA.value=draftEd.album;renderChips();};chWrap.appendChild(b);});}renderChips();"
            + "}else{var nt=document.createElement('div');nt.className='ssec';nt.style.fontSize='12px';nt.style.color='rgba(248,250,252,.72)';nt.textContent='Archive items keep their built-in title and author. You can customize Weather Mood tags below.';edBody.appendChild(nt);}"
            + "var d4=document.createElement('div');var l4=document.createElement('span');l4.className='lbl';l4.textContent='Weather Mood Tags';d4.appendChild(l4);var tWrap=document.createElement('div');tWrap.className='chips';d4.appendChild(tWrap);edBody.appendChild(d4);"
            + "function renderWChips(){tWrap.innerHTML='';W_OPTS.forEach(function(o){var on=draftEd.weatherTags.indexOf(o[0])>=0;var b=document.createElement('button');b.type='button';b.className='chip'+(on?' on':'');b.textContent=(on?'✓ ':'')+o[1];b.onclick=function(){if(o[0]==='none'){draftEd.weatherTags=['none'];}else{var arr=draftEd.weatherTags.filter(function(x){return x!=='none';});var ix=arr.indexOf(o[0]);if(ix>=0)arr.splice(ix,1);else arr.push(o[0]);draftEd.weatherTags=arr.length?arr:['none'];}renderWChips();};tWrap.appendChild(b);});}renderWChips();"
            + "edReset.style.display=stEd[it.id]?'inline-block':'none';}"
            + "edReset.onclick=function(){if(!editingId)return;delete stEd[editingId];closeEditSheet();renderAll();};"
            + "edSave.onclick=function(){if(!editingId||!draftEd)return;var it=getItem(editingId);if(!it){closeEditSheet();return;}var out={id:it.id},changed=false;"
            + "if(it.editableMeta){var nt=cleanTxt(draftEd.title,80)||(it.sourceType==='local-album'?'Local Album Photo':'Custom Backdrop'),nc=cleanTxt(draftEd.creator,64)||(it.sourceType==='local-album'?'Device Album':'Web Image'),na=cleanTxt(draftEd.album,48);"
            + "if(nt!==it.title){out.hasTitle=true;out.title=nt;changed=true;}if(nc!==it.creator){out.hasCreator=true;out.creator=nc;changed=true;}if(na!==(it.album||'')){out.hasAlbum=true;out.album=na;changed=true;}}"
            + "var origT=(it.weatherTags&&it.weatherTags.length?it.weatherTags:['none']).slice().sort().join(','),newT=draftEd.weatherTags.slice().sort().join(',');"
            + "if(origT!==newT){out.hasWeatherTags=true;out.weatherTags=draftEd.weatherTags.slice();changed=true;}"
            + "if(changed)stEd[it.id]=out;else delete stEd[it.id];closeEditSheet();renderAll();};"
            + "document.getElementById('edX').onclick=closeEditSheet;"
            + "edSh.onclick=function(e){if(e.target===edSh)closeEditSheet();};"
            + "function openReview(){renderReviewBody();revSh.className='sheet-bg open';}"
            + "function closeReview(){if(applying)return;revSh.className='sheet-bg';}"
            + "function renderReviewBody(){revBody.innerHTML='';var keeps=[],unkeeps=[],dels=[],eds=[];(lib.items||[]).forEach(function(it){if(stDel[it.id]){dels.push(it);return;}if(stKeep[it.id]===true&&!it.locked)keeps.push(it);else if(stKeep[it.id]===false&&it.locked)unkeeps.push(it);if(stEd[it.id])eds.push({it:it,ed:stEd[it.id]});});"
            + "function addSec(title,rows,makeSub,onUndo){if(!rows.length)return;var sc=document.createElement('div');sc.className='ssec';var h=document.createElement('h3');h.textContent=title+' ('+rows.length+')';sc.appendChild(h);rows.forEach(function(r){var it=r.it||r;var rw=document.createElement('div');rw.className='rrow';var im=document.createElement('img');im.className='rth';im.referrerPolicy='no-referrer';im.src=thumbSrc(it);var tx=document.createElement('div');tx.className='rtxt';var s1=document.createElement('strong');s1.textContent=it.title;var s2=document.createElement('span');s2.textContent=makeSub(r);tx.appendChild(s1);tx.appendChild(s2);var ub=document.createElement('button');ub.type='button';ub.className='ibtn';ub.textContent='Undo';ub.onclick=function(){onUndo(it);renderAll();if(stageCounts().tot===0)closeReview();else renderReviewBody();};rw.appendChild(im);rw.appendChild(tx);rw.appendChild(ub);sc.appendChild(rw);});revBody.appendChild(sc);}"
            + "addSec('Delete Queue',dels,function(it){return it.isActive?'Currently shown on TV · TV will switch automatically':it.categoryLabel;},function(it){delete stDel[it.id];});"
            + "addSec('Mark Keep',keeps,function(it){return 'Protect from purge · '+it.categoryLabel;},function(it){delete stKeep[it.id];});"
            + "addSec('Remove Keep',unkeeps,function(it){return it.categoryLabel;},function(it){delete stKeep[it.id];});"
            + "addSec('Edited Details',eds,function(r){var p=[],e=r.ed;if(e.hasAlbum)p.push('Album: '+(e.album||'Untagged'));if(e.hasWeatherTags)p.push('Weather: '+e.weatherTags.map(function(t){return W_LBL[t]||t;}).join(', '));if(e.hasTitle)p.push('Title updated');if(e.hasCreator)p.push('Author updated');return p.join(' · ');},function(it){delete stEd[it.id];});"
            + "if(!revBody.children.length){var em=document.createElement('div');em.className='empty';em.textContent='No changes staged.';revBody.appendChild(em);}}"
            + "document.getElementById('revX').onclick=closeReview;"
            + "document.getElementById('revBack').onclick=closeReview;"
            + "revSh.onclick=function(e){if(e.target===revSh)closeReview();};"
            + "document.getElementById('bRev').onclick=openReview;"
            + "document.getElementById('bClr').onclick=function(){stKeep={};stDel={};stEd={};renderAll();};"
            + "bView.onclick=function(){compact2=!compact2;bView.textContent=compact2?'2-Up':'1-Up';bView.className='ibtn'+(compact2?' on':'');renderGrid();};"
            + "bFlt.onclick=function(){fltOpen=!fltOpen;fltBox.className='flt'+(fltOpen?'':' hid');bFlt.className='ibtn'+(fltOpen?' on':'');};"
            + "catSel.onchange=function(){catF=catSel.value;renderAll();};"
            + "wSel.onchange=function(){wF=wSel.value;renderAll();};"
            + "qInp.oninput=function(){qF=qInp.value||'';qClr.style.display=qF?'inline-flex':'none';renderGrid();};"
            + "qClr.onclick=function(){qF='';qInp.value='';qClr.style.display='none';renderGrid();};"
            + "function applyState(nextSt){lib=nextSt||lib;if(!initApplied){initApplied=true;catF=lib.initialCategoryFilter||'all';wF=lib.initialWeatherFilter||'all';}renderAll();}"
            + "function fetchState(){return fetch(BASE+'/state.json',{cache:'no-store'}).then(function(r){if(!r.ok)throw new Error(r.status===403||r.status===404||r.status===410?'closed':'net');return r.json();}).then(function(s){applyState(s);return s;});}"
            + "bRef.onclick=function(){bRef.textContent='...';fetchState().then(function(){bRef.textContent='Sync';showMsg('Library synced with TV.','ok');}).catch(function(er){bRef.textContent='Sync';showMsg(er.message==='closed'?'TV dialog closed. Scan a new QR code on your TV if needed.':'Could not reach TV. Check Wi-Fi.','err');});};"
            + "revGo.onclick=function(){if(applying)return;var keepIds=[],unkeepIds=[],deleteIds=[],edits=[];"
            + "Object.keys(stDel).forEach(function(id){if(stDel[id])deleteIds.push(id);});"
            + "Object.keys(stKeep).forEach(function(id){if(stDel[id])return;if(stKeep[id]===true)keepIds.push(id);else if(stKeep[id]===false)unkeepIds.push(id);});"
            + "Object.keys(stEd).forEach(function(id){if(!stDel[id]&&stEd[id])edits.push(stEd[id]);});"
            + "var totalN=keepIds.length+unkeepIds.length+deleteIds.length+edits.length;if(!totalN)return;"
            + "applying=true;revGo.disabled=true;revGo.textContent='Applying to TV...';"
            + "fetch(BASE+'/apply',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({keepIds:keepIds,unkeepIds:unkeepIds,deleteIds:deleteIds,edits:edits})})"
            + ".then(function(r){return r.json().then(function(d){return{ok:r.ok,status:r.status,d:d};});})"
            + ".then(function(res){if(!res.ok||!res.d||!res.d.ok){throw new Error((res.d&&res.d.error)||(res.status===403||res.status===410?'TV session closed.':'Apply failed.'));}"
            + "if(res.d.synced&&res.d.state){return res.d.state;}"
            + "var seq=res.d.batchSeq||0,tries=0;"
            + "return new Promise(function(resolve){function poll(){tries++;fetchState().then(function(s){if((s&&s.ackBatchSeq>=seq)||tries>=12){resolve(s);}else{setTimeout(poll,350);}}).catch(function(){resolve(null);});}setTimeout(poll,300);});})"
            + ".then(function(fresh){stKeep={};stDel={};stEd={};applying=false;revGo.disabled=false;revGo.textContent='Apply to TV';if(fresh)applyState(fresh);closeReview();showMsg('Applied '+totalN+(totalN===1?' change':' changes')+' to your TV! Ready for more edits.','ok');})"
            + ".catch(function(err){applying=false;revGo.disabled=false;revGo.textContent='Apply to TV';showMsg(err&&err.message?err.message:'Could not reach TV. Your changes are still saved here — retry when ready.','err');});};"
            + "fetchState().catch(function(){hsub.textContent='Could not load TV library.';showMsg('Could not connect to TV. Check that your phone is on the same Wi-Fi.','err');});"
            + "</script></body></html>";
    }

    private void handleQrManageLibraryClient(Socket client, ServerSocket expectedSocket, String expectedToken) {
        try {
            client.setSoTimeout(30000);
            InputStream rawIn = new BufferedInputStream(client.getInputStream());
            OutputStream out = client.getOutputStream();

            ByteArrayOutputStream headerBuf = new ByteArrayOutputStream();
            int b;
            int headerLimit = 8192;
            boolean headersEnded = false;
            while (headerBuf.size() < headerLimit && (b = rawIn.read()) != -1) {
                headerBuf.write(b);
                int sz = headerBuf.size();
                byte[] arr = headerBuf.toByteArray();
                if (sz >= 4 && arr[sz - 4] == '\\r' && arr[sz - 3] == '\\n' && arr[sz - 2] == '\\r' && arr[sz - 1] == '\\n') {
                    headersEnded = true;
                    break;
                }
            }
            if (!headersEnded) {
                writeHttpResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Malformed request");
                return;
            }

            String headerText = new String(headerBuf.toByteArray(), StandardCharsets.ISO_8859_1);
            String[] lines = headerText.split("\\r\\n");
            if (lines.length == 0) {
                writeHttpResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Bad request");
                return;
            }
            String[] reqParts = lines[0].split(" ");
            if (reqParts.length < 2) {
                writeHttpResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Bad request line");
                return;
            }
            String method = reqParts[0].toUpperCase(Locale.US);
            String rawPath = reqParts[1];
            int qIdx = rawPath.indexOf('?');
            String path = qIdx >= 0 ? rawPath.substring(0, qIdx) : rawPath;

            String prefix = "/m/" + expectedToken;
            if (!path.equals(prefix) && !path.startsWith(prefix + "/")) {
                writeHttpResponse(out, 403, "Forbidden", "text/plain; charset=utf-8", "Invalid or expired QR manage session.");
                return;
            }
            String subPath = path.substring(prefix.length());

            if ("GET".equals(method)) {
                if (subPath.isEmpty() || "/".equals(subPath)) {
                    writeHttpResponse(out, 200, "OK", "text/html; charset=utf-8", buildQrManageLibraryHtml(expectedToken));
                    return;
                }
                if ("/state.json".equals(subPath)) {
                    String json;
                    synchronized (qrManageStateLock) {
                        json = qrManageStateJson != null ? qrManageStateJson : "{}";
                    }
                    writeHttpResponse(out, 200, "OK", "application/json; charset=utf-8", json);
                    return;
                }
                if (subPath.startsWith("/thumb/")) {
                    String rawKey = subPath.substring("/thumb/".length());
                    if (!isSafeQrThumbKey(rawKey)) {
                        writeHttpResponse(out, 400, "Bad Request", "text/plain; charset=utf-8", "Invalid thumbnail key.");
                        return;
                    }
                    File dir = getQrManageThumbsDir();
                    String dirCanonical = dir.getCanonicalPath();
                    File thumbFile = new File(dir, rawKey + ".jpg");
                    if (!thumbFile.exists() || !thumbFile.isFile() || !thumbFile.getCanonicalPath().startsWith(dirCanonical + File.separator)) {
                        writeHttpResponse(out, 404, "Not Found", "text/plain; charset=utf-8", "Thumbnail not ready.");
                        return;
                    }
                    long fLen = thumbFile.length();
                    if (fLen <= 0 || fLen > 1048576L) {
                        writeHttpResponse(out, 404, "Not Found", "text/plain; charset=utf-8", "Thumbnail unavailable.");
                        return;
                    }
                    byte[] imgBytes = new byte[(int) fLen];
                    try (FileInputStream fis = new FileInputStream(thumbFile)) {
                        int off = 0;
                        while (off < imgBytes.length) {
                            int r = fis.read(imgBytes, off, imgBytes.length - off);
                            if (r == -1) break;
                            off += r;
                        }
                        if (off != imgBytes.length) {
                            writeHttpResponse(out, 404, "Not Found", "text/plain; charset=utf-8", "Thumbnail incomplete.");
                            return;
                        }
                    }
                    writeHttpBytesResponse(out, 200, "OK", "image/jpeg", imgBytes);
                    return;
                }
                writeHttpResponse(out, 404, "Not Found", "text/plain; charset=utf-8", "Not found.");
                return;
            }

            if (!"POST".equals(method) || !"/apply".equals(subPath)) {
                writeHttpResponse(out, 405, "Method Not Allowed", "text/plain; charset=utf-8", "Method not allowed");
                return;
            }

            int contentLength = 0;
            String expectHeader = "";
            for (int i = 1; i < lines.length; i++) {
                int colon = lines[i].indexOf(':');
                if (colon <= 0) continue;
                String hName = lines[i].substring(0, colon).trim().toLowerCase(Locale.US);
                String hVal = lines[i].substring(colon + 1).trim();
                if ("content-length".equals(hName)) {
                    try {
                        contentLength = Integer.parseInt(hVal);
                    } catch (NumberFormatException ignored) {
                        contentLength = -1;
                    }
                } else if ("expect".equals(hName)) {
                    expectHeader = hVal;
                }
            }

            if ("100-continue".equalsIgnoreCase(expectHeader)) {
                out.write("HTTP/1.1 100 Continue\\r\\n\\r\\n".getBytes(StandardCharsets.US_ASCII));
                out.flush();
            }

            if (contentLength <= 0 || contentLength > 524288) {
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"Invalid payload size.\\"}");
                return;
            }

            byte[] bodyBytes = new byte[contentLength];
            int readTotal = 0;
            while (readTotal < contentLength) {
                int r = rawIn.read(bodyBytes, readTotal, contentLength - readTotal);
                if (r == -1) break;
                readTotal += r;
            }
            String bodyStr = new String(bodyBytes, 0, readTotal, StandardCharsets.UTF_8);
            JSONObject obj = new JSONObject(bodyStr);

            JSArray cleanKeepIds = new JSArray();
            JSONArray rawKeep = obj.optJSONArray("keepIds");
            if (rawKeep != null) {
                int lim = Math.min(rawKeep.length(), 1000);
                for (int i = 0; i < lim; i++) {
                    String id = sanitizeManageId(rawKeep.optString(i, ""));
                    if (!id.isEmpty()) cleanKeepIds.put(id);
                }
            }

            JSArray cleanUnkeepIds = new JSArray();
            JSONArray rawUnkeep = obj.optJSONArray("unkeepIds");
            if (rawUnkeep != null) {
                int lim = Math.min(rawUnkeep.length(), 1000);
                for (int i = 0; i < lim; i++) {
                    String id = sanitizeManageId(rawUnkeep.optString(i, ""));
                    if (!id.isEmpty()) cleanUnkeepIds.put(id);
                }
            }

            JSArray cleanDeleteIds = new JSArray();
            JSONArray rawDel = obj.optJSONArray("deleteIds");
            if (rawDel != null) {
                int lim = Math.min(rawDel.length(), 1000);
                for (int i = 0; i < lim; i++) {
                    String id = sanitizeManageId(rawDel.optString(i, ""));
                    if (!id.isEmpty()) cleanDeleteIds.put(id);
                }
            }

            JSArray cleanEdits = new JSArray();
            JSONArray rawEdits = obj.optJSONArray("edits");
            if (rawEdits != null) {
                int lim = Math.min(rawEdits.length(), 500);
                for (int i = 0; i < lim; i++) {
                    JSONObject ed = rawEdits.optJSONObject(i);
                    if (ed == null) continue;
                    String id = sanitizeManageId(ed.optString("id", ""));
                    if (id.isEmpty()) continue;
                    JSObject cleanEd = new JSObject();
                    cleanEd.put("id", id);
                    boolean hasAny = false;
                    if (ed.optBoolean("hasTitle", false)) {
                        cleanEd.put("hasTitle", true);
                        cleanEd.put("title", sanitizeUploadMetaText(ed.optString("title", ""), 80));
                        hasAny = true;
                    }
                    if (ed.optBoolean("hasCreator", false)) {
                        cleanEd.put("hasCreator", true);
                        cleanEd.put("creator", sanitizeUploadMetaText(ed.optString("creator", ""), 64));
                        hasAny = true;
                    }
                    if (ed.optBoolean("hasAlbum", false)) {
                        cleanEd.put("hasAlbum", true);
                        cleanEd.put("album", sanitizeUploadMetaText(ed.optString("album", ""), 48));
                        hasAny = true;
                    }
                    if (ed.optBoolean("hasWeatherTags", false)) {
                        JSArray cleanTags = new JSArray();
                        JSONArray rawTags = ed.optJSONArray("weatherTags");
                        if (rawTags != null) {
                            for (int j = 0; j < rawTags.length(); j++) {
                                String wt = sanitizeWeatherTagCode(rawTags.optString(j, ""));
                                if (wt != null) cleanTags.put(wt);
                            }
                        }
                        if (cleanTags.length() == 0) cleanTags.put("none");
                        cleanEd.put("hasWeatherTags", true);
                        cleanEd.put("weatherTags", cleanTags);
                        hasAny = true;
                    }
                    if (hasAny) cleanEdits.put(cleanEd);
                }
            }

            if (cleanKeepIds.length() == 0 && cleanUnkeepIds.length() == 0
                && cleanDeleteIds.length() == 0 && cleanEdits.length() == 0) {
                writeHttpResponse(out, 400, "Bad Request", "application/json; charset=utf-8", "{\\"ok\\":false,\\"error\\":\\"No changes to apply.\\"}");
                return;
            }

            long reqBatchSeq = qrManageNextBatchSeq.incrementAndGet();
            JSObject eventData = new JSObject();
            eventData.put("token", expectedToken);
            eventData.put("batchSeq", reqBatchSeq);
            eventData.put("keepIds", cleanKeepIds);
            eventData.put("unkeepIds", cleanUnkeepIds);
            eventData.put("deleteIds", cleanDeleteIds);
            eventData.put("edits", cleanEdits);
            notifyListeners("qrLibraryManageApplied", eventData);

            boolean synced = false;
            String freshStateJson = null;
            long deadline = System.currentTimeMillis() + 4500L;
            synchronized (qrManageStateLock) {
                while (qrManageAckSeq < reqBatchSeq && qrServerSocket == expectedSocket) {
                    long rem = deadline - System.currentTimeMillis();
                    if (rem <= 0) break;
                    qrManageStateLock.wait(Math.min(250L, rem));
                }
                if (qrManageAckSeq >= reqBatchSeq) {
                    synced = true;
                    freshStateJson = qrManageStateJson;
                }
            }

            if (synced && freshStateJson != null && !freshStateJson.isEmpty()) {
                writeHttpResponse(
                    out,
                    200,
                    "OK",
                    "application/json; charset=utf-8",
                    "{\\"ok\\":true,\\"synced\\":true,\\"batchSeq\\":" + reqBatchSeq + ",\\"state\\":" + freshStateJson + "}"
                );
            } else {
                writeHttpResponse(
                    out,
                    200,
                    "OK",
                    "application/json; charset=utf-8",
                    "{\\"ok\\":true,\\"synced\\":false,\\"batchSeq\\":" + reqBatchSeq + "}"
                );
            }
        } catch (Throwable ignored) {
            // Client timed out or disconnected
        } finally {
            try {
                client.close();
            } catch (Throwable ignored) {
                // Ignore
            }
        }
    }

    @PluginMethod
    public void startQrManageLibrarySession(PluginCall call) {
        stopQrPasteInternal();

        String snapshotJson = call.getString("snapshotJson", "{}");
        if (snapshotJson == null || snapshotJson.trim().isEmpty()) {
            snapshotJson = "{}";
        }

        InetAddress lanAddr = resolveLocalLanIpv4();
        if (lanAddr == null) {
            call.reject("No active Wi-Fi or Ethernet IPv4 address found.");
            return;
        }

        try {
            final ServerSocket server = new ServerSocket(0, 32);
            server.setReuseAddress(true);
            server.setSoTimeout(1500);
            final String token = generateQrToken();
            final int port = server.getLocalPort();
            final String hostIp = lanAddr.getHostAddress();
            final String sessionUrl = "http://" + hostIp + ":" + port + "/m/" + token;

            synchronized (qrManageStateLock) {
                qrManageStateJson = snapshotJson;
                qrManageAckSeq = qrManageNextBatchSeq.get();
                qrManageStateLock.notifyAll();
            }

            Thread worker = new Thread(() -> {
                while (!Thread.currentThread().isInterrupted() && !server.isClosed()) {
                    try {
                        final Socket client = server.accept();
                        Thread handler = new Thread(() -> handleQrManageLibraryClient(client, server, token));
                        handler.setDaemon(true);
                        handler.start();
                    } catch (SocketTimeoutException ignored) {
                        // Loop check
                    } catch (Throwable ignored) {
                        break;
                    }
                }
            }, "TvQrManageLibraryServer");
            worker.setDaemon(true);

            synchronized (qrLock) {
                qrServerSocket = server;
                qrServerThread = worker;
            }
            acquireQrWifiLock();
            worker.start();

            JSObject res = new JSObject();
            res.put("url", sessionUrl);
            res.put("token", token);
            res.put("ip", hostIp);
            res.put("port", port);
            call.resolve(res);
        } catch (Exception ex) {
            stopQrPasteInternal();
            call.reject("Unable to start local QR library manager server", ex);
        }
    }

    @PluginMethod
    public void updateQrManageLibrarySession(PluginCall call) {
        String snapshotJson = call.getString("snapshotJson", null);
        Integer ackInt = call.getInt("ackBatchSeq");
        synchronized (qrManageStateLock) {
            if (snapshotJson != null && !snapshotJson.trim().isEmpty()) {
                qrManageStateJson = snapshotJson;
            }
            if (ackInt != null && ackInt.longValue() > qrManageAckSeq) {
                qrManageAckSeq = ackInt.longValue();
            }
            qrManageStateLock.notifyAll();
        }
        call.resolve();
    }

    @PluginMethod
    public void saveQrManageThumbnail(PluginCall call) {
        String thumbKey = call.getString("thumbKey", "");
        String rawB64 = call.getString("dataBase64", "");
        if (!isSafeQrThumbKey(thumbKey) || rawB64 == null || rawB64.isEmpty()) {
            call.reject("Invalid thumbnail data.");
            return;
        }
        try {
            String cleanB64 = rawB64;
            int comma = cleanB64.indexOf(',');
            if (comma >= 0) {
                cleanB64 = cleanB64.substring(comma + 1);
            }
            byte[] decoded = Base64.decode(cleanB64, Base64.DEFAULT);
            if (decoded == null || decoded.length == 0 || decoded.length > 524288) {
                call.reject("Invalid thumbnail size.");
                return;
            }
            File dir = getQrManageThumbsDir();
            String dirCanonical = dir.getCanonicalPath();
            File outFile = new File(dir, thumbKey + ".jpg");
            if (!outFile.getCanonicalPath().startsWith(dirCanonical + File.separator)) {
                call.reject("Invalid thumbnail path.");
                return;
            }
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(decoded);
                fos.flush();
            }
            call.resolve();
        } catch (Exception ex) {
            call.reject("Unable to save thumbnail", ex);
        }
    }

    @PluginMethod
    public void stopQrManageLibrarySession(PluginCall call) {
        stopQrPasteInternal();
        call.resolve();
    }

    @PluginMethod
    public void clearImageCache(PluginCall call) {
        cleanupStaleQrUploads(10 * 60 * 1000L);
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                final WebView webView = getBridge().getWebView();
                webView.post(() -> {
                    try {
                        webView.clearCache(true);
                    } catch (Throwable ignored) {
                        // Ignore cache clear failures
                    }
                });
            }
        } catch (Throwable ignored) {
            // Ignore bridge lookup errors
        }
        call.resolve();
    }
}
`;
  fs.writeFileSync(settingsPluginPath, settingsPluginJava, 'utf8');
  console.log('Generated TvSystemSettingsPlugin.java.');

  const appsPluginPath = path.join(javaPkgDir, 'TvAppsPlugin.kt');
  const appsPluginKt = `package com.ambient.tvlauncher

import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.pm.ResolveInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.drawable.Drawable
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Base64
import androidx.core.content.FileProvider
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.roundToInt

@CapacitorPlugin(name = "TvApps")
class TvAppsPlugin : Plugin() {

    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val updateExecutor = Executors.newSingleThreadExecutor()
    private val safePackageRegex = Regex("^[a-zA-Z0-9_.]+$")
    private val updateInProgress = AtomicBoolean(false)
    private val updateCancelled = AtomicBoolean(false)

    private data class ResolvedEntry(
        val packageName: String,
        val resolveInfo: ResolveInfo?,
        val activityInfo: ActivityInfo?,
        val appInfo: ApplicationInfo?,
        val isTvApp: Boolean
    )

    @PluginMethod
    fun getInstalledApps(call: PluginCall) {
        ioExecutor.execute {
            try {
                val pm = context.packageManager
                val selfPackage = context.packageName

                val leanbackIntent = Intent(Intent.ACTION_MAIN).apply {
                    addCategory(Intent.CATEGORY_LEANBACK_LAUNCHER)
                }
                val standardIntent = Intent(Intent.ACTION_MAIN).apply {
                    addCategory(Intent.CATEGORY_LAUNCHER)
                }

                val leanbackApps = runCatching { queryActivitiesCompat(pm, leanbackIntent) }.getOrDefault(emptyList())
                val standardApps = runCatching { queryActivitiesCompat(pm, standardIntent) }.getOrDefault(emptyList())

                val uniqueByPackage = LinkedHashMap<String, ResolvedEntry>()

                for (ri in leanbackApps) {
                    val act = ri.activityInfo ?: continue
                    val pkg = act.packageName ?: continue
                    if (pkg.isBlank() || pkg == selfPackage) continue
                    if (!uniqueByPackage.containsKey(pkg)) {
                        uniqueByPackage[pkg] = ResolvedEntry(
                            packageName = pkg,
                            resolveInfo = ri,
                            activityInfo = act,
                            appInfo = act.applicationInfo,
                            isTvApp = true
                        )
                    }
                }

                for (ri in standardApps) {
                    val act = ri.activityInfo ?: continue
                    val pkg = act.packageName ?: continue
                    if (pkg.isBlank() || pkg == selfPackage) continue
                    if (!uniqueByPackage.containsKey(pkg)) {
                        uniqueByPackage[pkg] = ResolvedEntry(
                            packageName = pkg,
                            resolveInfo = ri,
                            activityInfo = act,
                            appInfo = act.applicationInfo,
                            isTvApp = false
                        )
                    }
                }

                // Fallback scan for OEM Android TV ROMs where queryIntentActivities omits launchable packages
                val installedApps = runCatching { getInstalledApplicationsCompat(pm) }.getOrDefault(emptyList())
                for (appInfo in installedApps) {
                    val pkg = appInfo.packageName ?: continue
                    if (pkg.isBlank() || pkg == selfPackage || uniqueByPackage.containsKey(pkg)) continue

                    val leanbackLaunch = runCatching { pm.getLeanbackLaunchIntentForPackage(pkg) }.getOrNull()
                    val standardLaunch = if (leanbackLaunch == null) {
                        runCatching { pm.getLaunchIntentForPackage(pkg) }.getOrNull()
                    } else null

                    val targetIntent = leanbackLaunch ?: standardLaunch ?: continue
                    val resolved = runCatching { resolveActivityCompat(pm, targetIntent) }.getOrNull()

                    uniqueByPackage[pkg] = ResolvedEntry(
                        packageName = pkg,
                        resolveInfo = resolved,
                        activityInfo = resolved?.activityInfo,
                        appInfo = appInfo,
                        isTvApp = leanbackLaunch != null
                    )
                }

                val entries = uniqueByPackage.values.mapNotNull { item ->
                    runCatching {
                        val pkg = item.packageName
                        val label = runCatching {
                            item.resolveInfo?.loadLabel(pm)?.toString()?.trim()
                                ?: item.appInfo?.loadLabel(pm)?.toString()?.trim()
                        }.getOrNull().takeUnless { it.isNullOrBlank() } ?: pkg

                        val version = getPackageVersionCompat(pm, pkg)
                        val category = resolveCategoryLabel(item.appInfo, item.isTvApp)

                        val bannerDrawable = resolveBannerDrawable(pm, item)
                        val (iconDataUrl, iconTransparent, iconIsBanner) = if (bannerDrawable != null) {
                            encodeWideBanner16x9Base64(bannerDrawable, fillWide = true)
                        } else {
                            val iconDrawable = runCatching {
                                pm.getApplicationIcon(pkg)
                            }.getOrElse {
                                item.resolveInfo?.loadIcon(pm) ?: item.appInfo?.loadIcon(pm)
                            }
                            encodeFallbackIcon16x9Base64(iconDrawable)
                        }

                        Triple(item.isTvApp, label.lowercase(), JSObject().apply {
                            put("name", label)
                            put("packageName", pkg)
                            put("icon", iconDataUrl)
                            put("iconTransparent", iconTransparent)
                            put("iconIsBanner", iconIsBanner)
                            put("version", version)
                            put("category", category)
                            put("isTvApp", item.isTvApp)
                        })
                    }.getOrNull()
                }.sortedWith(
                    compareByDescending<Triple<Boolean, String, JSObject>> { it.first }
                        .thenBy { it.second }
                )

                val jsonApps = JSArray()
                for ((_, _, obj) in entries) {
                    jsonApps.put(obj)
                }

                val result = JSObject()
                result.put("apps", jsonApps)
                call.resolve(result)
            } catch (ex: Exception) {
                call.reject("Failed to query installed apps", ex)
            }
        }
    }

    @PluginMethod
    fun launchApp(call: PluginCall) {
        val packageName = call.getString("packageName")?.trim() ?: ""
        if (!safePackageRegex.matches(packageName) || packageName == context.packageName) {
            call.reject("Invalid target package name")
            return
        }

        val pm = context.packageManager
        val launchIntent = pm.getLeanbackLaunchIntentForPackage(packageName)
            ?: pm.getLaunchIntentForPackage(packageName)

        if (launchIntent == null) {
            call.reject("No launchable activity found for package")
            return
        }

        launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            context.startActivity(launchIntent)
            val result = JSObject()
            result.put("launched", true)
            result.put("packageName", packageName)
            call.resolve(result)
        } catch (ex: Exception) {
            call.reject("Unable to launch application", ex)
        }
    }

    @PluginMethod
    fun openAppDetails(call: PluginCall) {
        val packageName = call.getString("packageName")?.trim() ?: ""
        if (!safePackageRegex.matches(packageName)) {
            call.reject("Invalid target package name")
            return
        }

        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.fromParts("package", packageName, null)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            context.startActivity(intent)
            call.resolve(JSObject().put("opened", true))
        } catch (ex: Exception) {
            call.reject("Unable to open app details", ex)
        }
    }

    @PluginMethod
    fun uninstallApp(call: PluginCall) {
        val packageName = call.getString("packageName")?.trim() ?: ""
        if (!safePackageRegex.matches(packageName) || packageName == context.packageName) {
            call.reject("Invalid target package name")
            return
        }

        val intent = Intent(Intent.ACTION_DELETE).apply {
            data = Uri.fromParts("package", packageName, null)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            context.startActivity(intent)
            call.resolve(JSObject().put("initiated", true))
        } catch (ex: Exception) {
            call.reject("Unable to start uninstall flow", ex)
        }
    }

    private fun canRequestPackageInstallsCompat(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return true
        }
        return runCatching { context.packageManager.canRequestPackageInstalls() }.getOrDefault(false)
    }

    @PluginMethod
    fun canInstallUpdates(call: PluginCall) {
        call.resolve(JSObject().put("canInstall", canRequestPackageInstallsCompat()))
    }

    @PluginMethod
    fun openInstallPermissionSettings(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.resolve(JSObject().put("opened", false))
            return
        }
        val pm = context.packageManager
        val pkgUri = Uri.parse("package:" + context.packageName)
        val candidates = listOf(
            Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, pkgUri).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            },
            Intent(Settings.ACTION_SECURITY_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            },
            Intent(Settings.ACTION_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
        )
        for (intent in candidates) {
            try {
                if (intent.resolveActivity(pm) != null) {
                    context.startActivity(intent)
                    call.resolve(JSObject().put("opened", true))
                    return
                }
            } catch (_: Throwable) {
                // Try next fallback settings screen
            }
        }
        call.resolve(JSObject().put("opened", false))
    }

    @PluginMethod
    fun cancelAppUpdateDownload(call: PluginCall) {
        updateCancelled.set(true)
        call.resolve(JSObject().put("cancelled", true))
    }

    private fun getUpdatesCacheDir(): File {
        val dir = File(context.cacheDir, "updates")
        if (!dir.exists()) {
            dir.mkdirs()
        }
        return dir
    }

    private fun cleanupUpdatesDir(keepFileName: String? = null) {
        try {
            val dir = File(context.cacheDir, "updates")
            if (!dir.exists() || !dir.isDirectory) return
            val files = dir.listFiles() ?: return
            for (f in files) {
                if (f != null && f.isFile && f.name != keepFileName) {
                    f.delete()
                }
            }
        } catch (_: Throwable) {
            // Ignore cleanup failure
        }
    }

    private fun sanitizeVersionFileTag(rawTag: String?): String {
        val src = (rawTag ?: "").trim()
        val sb = StringBuilder()
        for (ch in src) {
            if (sb.length >= 32) break
            if ((ch in 'a'..'z') || (ch in 'A'..'Z') || (ch in '0'..'9') || ch == '.' || ch == '_' || ch == '-') {
                sb.append(ch)
            }
        }
        val cleaned = sb.toString().trim('.', '-', '_')
        return if (cleaned.isNotEmpty()) cleaned else "latest"
    }

    private fun isTrustedGithubAssetUrl(rawUrl: String): Boolean {
        return try {
            val parsed = URL(rawUrl)
            if (!"https".equals(parsed.protocol, ignoreCase = true)) return false
            if (!parsed.userInfo.isNullOrEmpty()) return false
            val port = parsed.port
            if (port != -1 && port != 443) return false
            val host = (parsed.host ?: "").lowercase()
            val allowedHost = host == "github.com"
                || host == "objects.githubusercontent.com"
                || host == "release-assets.githubusercontent.com"
                || host == "github-releases.githubusercontent.com"
            if (!allowedHost) return false

            val addrs = InetAddress.getAllByName(host)
            if (addrs.isEmpty()) return false
            for (addr in addrs) {
                if (addr.isAnyLocalAddress
                    || addr.isLoopbackAddress
                    || addr.isLinkLocalAddress
                    || addr.isSiteLocalAddress
                    || addr.isMulticastAddress
                ) {
                    return false
                }
            }
            true
        } catch (_: Throwable) {
            false
        }
    }

    private fun verifyDownloadedSelfApk(apkFile: File): Boolean {
        if (!apkFile.exists() || !apkFile.isFile || apkFile.length() < 102400L) {
            return false
        }
        // Verify ZIP/APK header magic bytes PK\x03\x04
        try {
            val header = ByteArray(4)
            apkFile.inputStream().use { stream ->
                if (stream.read(header) != 4) return false
            }
            if (header[0] != 0x50.toByte() || header[1] != 0x4B.toByte()
                || header[2] != 0x03.toByte() || header[3] != 0x04.toByte()
            ) {
                return false
            }
        } catch (_: Throwable) {
            return false
        }

        return try {
            val pm = context.packageManager
            val pkgInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageArchiveInfo(
                    apkFile.absolutePath,
                    PackageManager.PackageInfoFlags.of(0)
                )
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageArchiveInfo(apkFile.absolutePath, 0)
            }
            pkgInfo != null && pkgInfo.packageName == context.packageName
        } catch (_: Throwable) {
            false
        }
    }

    private fun emitUpdateProgress(
        status: String,
        bytesDownloaded: Long,
        totalBytes: Long,
        percent: Int
    ) {
        val evt = JSObject()
        evt.put("status", status)
        evt.put("bytesDownloaded", bytesDownloaded)
        evt.put("totalBytes", totalBytes)
        evt.put("percent", percent)
        notifyListeners("apkUpdateProgress", evt)
    }

    private fun launchApkInstallerIntent(apkFile: File): Boolean {
        val authority = context.packageName + ".fileprovider"
        val apkUri = FileProvider.getUriForFile(context, authority, apkFile)
        val viewIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(apkUri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true)
        }
        try {
            context.startActivity(viewIntent)
            return true
        } catch (_: ActivityNotFoundException) {
            @Suppress("DEPRECATION")
            val installIntent = Intent(Intent.ACTION_INSTALL_PACKAGE).apply {
                data = apkUri
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true)
            }
            return try {
                context.startActivity(installIntent)
                true
            } catch (_: Throwable) {
                false
            }
        } catch (_: Throwable) {
            return false
        }
    }

    @PluginMethod
    fun downloadAndInstallUpdate(call: PluginCall) {
        val rawUrl = call.getString("apkUrl")?.trim() ?: ""
        val versionTag = sanitizeVersionFileTag(call.getString("versionTag"))
        val expectedSizeHint = (call.getDouble("expectedSizeBytes") ?: 0.0).toLong().coerceAtLeast(0L)

        if (!isTrustedGithubAssetUrl(rawUrl)) {
            call.reject("Update URL must be an HTTPS GitHub release asset.")
            return
        }

        if (!updateInProgress.compareAndSet(false, true)) {
            call.reject("An update download is already in progress.")
            return
        }
        updateCancelled.set(false)

        updateExecutor.execute {
            val updatesDir = getUpdatesCacheDir()
            val dirCanonical = updatesDir.canonicalPath
            val finalFileName = "ambient-tv-" + versionTag + ".apk"
            val finalApkFile = File(updatesDir, finalFileName)
            val tempApkFile = File(updatesDir, finalFileName + ".part")

            try {
                if (!finalApkFile.canonicalPath.startsWith(dirCanonical + File.separator)
                    || !tempApkFile.canonicalPath.startsWith(dirCanonical + File.separator)
                ) {
                    call.reject("Invalid cache destination path.")
                    return@execute
                }

                // Reuse already-downloaded, verified APK for this exact version (e.g. after granting permission)
                if (verifyDownloadedSelfApk(finalApkFile)) {
                    cleanupUpdatesDir(keepFileName = finalFileName)
                    val len = finalApkFile.length()
                    if (!canRequestPackageInstallsCompat()) {
                        emitUpdateProgress("permission-required", len, len, 100)
                        call.resolve(
                            JSObject()
                                .put("status", "permission-required")
                                .put("cached", true)
                        )
                        return@execute
                    }
                    val launched = launchApkInstallerIntent(finalApkFile)
                    if (!launched) {
                        call.reject("Could not open Android's package installer on this TV.")
                        return@execute
                    }
                    emitUpdateProgress("installer-launched", len, len, 100)
                    call.resolve(
                        JSObject()
                            .put("status", "installer-launched")
                            .put("cached", true)
                    )
                    return@execute
                }

                cleanupUpdatesDir()
                if (tempApkFile.exists()) {
                    tempApkFile.delete()
                }

                emitUpdateProgress("downloading", 0L, expectedSizeHint, 0)

                var currentUrl = rawUrl
                var connection: HttpURLConnection? = null
                var redirectCount = 0
                while (redirectCount < 6) {
                    if (updateCancelled.get()) {
                        emitUpdateProgress("cancelled", 0L, expectedSizeHint, 0)
                        call.resolve(
                            JSObject()
                                .put("status", "cancelled")
                                .put("cached", false)
                        )
                        return@execute
                    }
                    if (!isTrustedGithubAssetUrl(currentUrl)) {
                        call.reject("Blocked untrusted redirect host during update download.")
                        return@execute
                    }
                    val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                        instanceFollowRedirects = false
                        connectTimeout = 15000
                        readTimeout = 30000
                        requestMethod = "GET"
                        setRequestProperty("Accept", "application/vnd.android.package-archive, application/octet-stream")
                        setRequestProperty("User-Agent", "AmbientTvLauncher-Updater/1.0")
                    }
                    val code = conn.responseCode
                    if (code == HttpURLConnection.HTTP_MOVED_PERM
                        || code == HttpURLConnection.HTTP_MOVED_TEMP
                        || code == HttpURLConnection.HTTP_SEE_OTHER
                        || code == 307
                        || code == 308
                    ) {
                        val location = conn.getHeaderField("Location")
                        conn.disconnect()
                        if (location.isNullOrBlank()) {
                            call.reject("Broken redirect while fetching update APK.")
                            return@execute
                        }
                        currentUrl = URL(URL(currentUrl), location).toString()
                        redirectCount += 1
                        continue
                    }
                    connection = conn
                    break
                }

                if (connection == null) {
                    call.reject("Too many redirects while downloading update APK.")
                    return@execute
                }

                try {
                    val statusCode = connection.responseCode
                    if (statusCode < 200 || statusCode >= 300) {
                        call.reject("Download failed with HTTP status " + statusCode + ".")
                        return@execute
                    }

                    val headerLen = connection.getHeaderField("Content-Length")?.trim()?.toLongOrNull()
                        ?: connection.contentLength.toLong()
                    val totalBytes = if (headerLen > 0L) headerLen else expectedSizeHint
                    val maxBytes = 150L * 1024L * 1024L
                    if (totalBytes > maxBytes) {
                        call.reject("Update package exceeds 150 MB safety limit.")
                        return@execute
                    }

                    var downloaded = 0L
                    var lastEmitMs = 0L
                    var lastEmitPct = -1

                    BufferedInputStream(connection.inputStream, 16384).use { input ->
                        FileOutputStream(tempApkFile).use { output ->
                            val buf = ByteArray(16384)
                            while (true) {
                                if (updateCancelled.get()) {
                                    tempApkFile.delete()
                                    emitUpdateProgress("cancelled", downloaded, totalBytes, 0)
                                    call.resolve(
                                        JSObject()
                                            .put("status", "cancelled")
                                            .put("cached", false)
                                    )
                                    return@execute
                                }
                                val read = input.read(buf)
                                if (read == -1) break
                                downloaded += read
                                if (downloaded > maxBytes) {
                                    tempApkFile.delete()
                                    call.reject("Update package exceeded 150 MB safety limit.")
                                    return@execute
                                }
                                output.write(buf, 0, read)

                                val pct = if (totalBytes > 0L) {
                                    ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 99)
                                } else {
                                    0
                                }
                                val now = System.currentTimeMillis()
                                if (now - lastEmitMs >= 160L || pct >= lastEmitPct + 2) {
                                    lastEmitMs = now
                                    lastEmitPct = pct
                                    emitUpdateProgress("downloading", downloaded, totalBytes, pct)
                                }
                            }
                            output.flush()
                        }
                    }

                    emitUpdateProgress("verifying", downloaded, downloaded, 100)

                    if (!verifyDownloadedSelfApk(tempApkFile)) {
                        tempApkFile.delete()
                        call.reject("Downloaded file is not a valid Ambient TV Launcher APK.")
                        return@execute
                    }

                    if (finalApkFile.exists()) {
                        finalApkFile.delete()
                    }
                    if (!tempApkFile.renameTo(finalApkFile)) {
                        tempApkFile.delete()
                        call.reject("Could not finalize downloaded update file.")
                        return@execute
                    }

                    val finalSize = finalApkFile.length()
                    if (!canRequestPackageInstallsCompat()) {
                        emitUpdateProgress("permission-required", finalSize, finalSize, 100)
                        call.resolve(
                            JSObject()
                                .put("status", "permission-required")
                                .put("cached", true)
                        )
                        return@execute
                    }

                    val launched = launchApkInstallerIntent(finalApkFile)
                    if (!launched) {
                        call.reject("Could not open Android's package installer on this TV.")
                        return@execute
                    }

                    emitUpdateProgress("installer-launched", finalSize, finalSize, 100)
                    call.resolve(
                        JSObject()
                            .put("status", "installer-launched")
                            .put("cached", false)
                    )
                } finally {
                    connection.disconnect()
                }
            } catch (ex: Exception) {
                if (tempApkFile.exists()) {
                    tempApkFile.delete()
                }
                val msg = ex.message?.takeIf { it.isNotBlank() } ?: "Could not download update APK."
                call.reject(msg, ex)
            } finally {
                updateInProgress.set(false)
            }
        }
    }

    private fun resolveBannerDrawable(pm: PackageManager, entry: ResolvedEntry): Drawable? {
        runCatching { entry.activityInfo?.loadBanner(pm) }.getOrNull()?.let { return it }
        val actName = entry.activityInfo?.name
        if (!actName.isNullOrBlank()) {
            runCatching {
                pm.getActivityBanner(ComponentName(entry.packageName, actName))
            }.getOrNull()?.let { return it }
        }
        runCatching { pm.getApplicationBanner(entry.packageName) }.getOrNull()?.let { return it }
        return runCatching { entry.appInfo?.loadBanner(pm) }.getOrNull()
    }

    private fun queryActivitiesCompat(pm: PackageManager, intent: Intent): List<ResolveInfo> {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.queryIntentActivities(
                intent,
                PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_ALL.toLong())
            )
        } else {
            @Suppress("DEPRECATION")
            pm.queryIntentActivities(intent, PackageManager.MATCH_ALL)
        }
    }

    private fun resolveActivityCompat(pm: PackageManager, intent: Intent): ResolveInfo? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.resolveActivity(intent, PackageManager.ResolveInfoFlags.of(0))
        } else {
            @Suppress("DEPRECATION")
            pm.resolveActivity(intent, 0)
        }
    }

    private fun getInstalledApplicationsCompat(pm: PackageManager): List<ApplicationInfo> {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.getInstalledApplications(PackageManager.ApplicationInfoFlags.of(0))
        } else {
            @Suppress("DEPRECATION")
            pm.getInstalledApplications(0)
        }
    }

    private fun getPackageVersionCompat(pm: PackageManager, packageName: String): String {
        return runCatching {
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(packageName, 0)
            }
            info.versionName?.takeIf { it.isNotBlank() } ?: "1.0"
        }.getOrDefault("1.0")
    }

    private fun resolveCategoryLabel(appInfo: ApplicationInfo?, isTvApp: Boolean): String {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && appInfo != null) {
            when (appInfo.category) {
                ApplicationInfo.CATEGORY_GAME -> return "Games"
                ApplicationInfo.CATEGORY_AUDIO -> return "Music & Audio"
                ApplicationInfo.CATEGORY_VIDEO -> return "Video & Streaming"
                ApplicationInfo.CATEGORY_IMAGE -> return "Photos & Media"
                ApplicationInfo.CATEGORY_SOCIAL -> return "Social"
                ApplicationInfo.CATEGORY_NEWS -> return "News"
                ApplicationInfo.CATEGORY_MAPS -> return "Maps & Navigation"
                ApplicationInfo.CATEGORY_PRODUCTIVITY -> return "Productivity"
            }
        }
        return if (isTvApp) "Android TV" else "Installed App"
    }

    private fun encodeWideBanner16x9Base64(drawable: Drawable, fillWide: Boolean): Triple<String, Boolean, Boolean> {
        val targetW = 256
        val targetH = 144
        val bitmap = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        canvas.drawColor(Color.rgb(5, 6, 8))

        val iw = drawable.intrinsicWidth
        val ih = drawable.intrinsicHeight
        val isWideDrawable = iw <= 0 || ih <= 0 || (iw.toFloat() / ih.toFloat()) >= 1.35f

        if (fillWide && isWideDrawable) {
            drawable.setBounds(0, 0, targetW, targetH)
            drawable.draw(canvas)
        } else {
            val boxH = (targetH * 0.72f).roundToInt()
            val ratio = if (iw > 0 && ih > 0) iw.toFloat() / ih.toFloat() else 1f
            val boxW = (boxH * ratio).roundToInt().coerceAtMost((targetW * 0.86f).roundToInt())
            val left = (targetW - boxW) / 2
            val top = (targetH - boxH) / 2
            drawable.setBounds(left, top, left + boxW, top + boxH)
            drawable.draw(canvas)
        }

        val stream = ByteArrayOutputStream()
        val format = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Bitmap.CompressFormat.WEBP_LOSSY
        } else {
            @Suppress("DEPRECATION")
            Bitmap.CompressFormat.WEBP
        }
        bitmap.compress(format, 85, stream)
        bitmap.recycle()

        val encoded = Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP)
        return Triple("data:image/webp;base64,$encoded", false, true)
    }

    private fun encodeFallbackIcon16x9Base64(drawable: Drawable?): Triple<String, Boolean, Boolean> {
        if (drawable == null) return Triple("", true, false)
        val targetW = 256
        val targetH = 144
        val bitmap = Bitmap.createBitmap(targetW, targetH, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        canvas.drawColor(Color.rgb(5, 6, 8))

        val iw = drawable.intrinsicWidth
        val ih = drawable.intrinsicHeight
        val boxH = (targetH * 0.68f).roundToInt()
        val ratio = if (iw > 0 && ih > 0) iw.toFloat() / ih.toFloat() else 1f
        val boxW = (boxH * ratio).roundToInt().coerceAtMost((targetW * 0.84f).roundToInt())
        val left = (targetW - boxW) / 2
        val top = (targetH - boxH) / 2
        drawable.setBounds(left, top, left + boxW, top + boxH)
        drawable.draw(canvas)

        val stream = ByteArrayOutputStream()
        val format = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Bitmap.CompressFormat.WEBP_LOSSY
        } else {
            @Suppress("DEPRECATION")
            Bitmap.CompressFormat.WEBP
        }
        bitmap.compress(format, 85, stream)
        bitmap.recycle()

        val encoded = Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP)
        return Triple("data:image/webp;base64,$encoded", false, true)
    }
}
`;
  fs.writeFileSync(appsPluginPath, appsPluginKt, 'utf8');
  console.log('Generated TvAppsPlugin.kt.');

  const splashLogoViewPath = path.join(javaPkgDir, 'RetroTvSplashLogoView.java');
  const splashLogoViewJava = `package com.ambient.tvlauncher;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.util.AttributeSet;
import android.view.View;
import android.view.animation.LinearInterpolator;

/**
 * Draws the Ambient TV retro logo with a yellow sun dot arcing left-to-right
 * behind the horizon hills, cloud, and TV frame while WebView loads.
 */
public class RetroTvSplashLogoView extends View {
    private static final float VB_LEFT = 90f;
    private static final float VB_TOP = 78f;
    private static final float VB_SIZE = 350f;

    private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint strokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint skyPaint = new Paint(Paint.ANTI_ALIAS_FLAG);

    private final Path topPath = new Path();
    private final Path sidePath = new Path();
    private final Path frontBezelPath = new Path();
    private final Path backHillPath = new Path();
    private final Path frontHillPath = new Path();
    private final RectF screenRect = new RectF(146f, 246f, 336f, 382f);
    private final RectF cloudRect = new RectF(196f, 273f, 244f, 285f);
    private final RectF baseRect = new RectF(240f, 194f, 284f, 206f);

    private float sunProgress = 0.22f;
    private ValueAnimator animator;

    public RetroTvSplashLogoView(Context context) {
        super(context);
        init();
    }

    public RetroTvSplashLogoView(Context context, AttributeSet attrs) {
        super(context, attrs);
        init();
    }

    public RetroTvSplashLogoView(Context context, AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
        init();
    }

    private void init() {
        fillPaint.setStyle(Paint.Style.FILL);
        strokePaint.setStyle(Paint.Style.STROKE);
        strokePaint.setStrokeWidth(9f);
        strokePaint.setStrokeCap(Paint.Cap.ROUND);
        strokePaint.setColor(0xFF4A5A7A);

        skyPaint.setStyle(Paint.Style.FILL);
        skyPaint.setShader(new LinearGradient(
            146f, 246f, 146f, 382f,
            new int[] { 0xFFF6B58A, 0xFFE0809A, 0xFF8A6BB5 },
            new float[] { 0.0f, 0.55f, 1.0f },
            Shader.TileMode.CLAMP
        ));

        topPath.moveTo(116f, 222f);
        topPath.lineTo(170f, 190f);
        topPath.lineTo(414f, 190f);
        topPath.lineTo(362f, 222f);
        topPath.close();

        sidePath.moveTo(362f, 222f);
        sidePath.lineTo(414f, 190f);
        sidePath.lineTo(414f, 366f);
        sidePath.lineTo(362f, 406f);
        sidePath.close();

        // Front TV frame with hollow screen window (EVEN_ODD) so the yellow sun stays behind the TV bezel too
        frontBezelPath.setFillType(Path.FillType.EVEN_ODD);
        frontBezelPath.addRect(116f, 222f, 362f, 406f, Path.Direction.CW);
        frontBezelPath.addRect(screenRect, Path.Direction.CCW);

        backHillPath.moveTo(146f, 338f);
        backHillPath.quadTo(190f, 299f, 236f, 329f);
        backHillPath.quadTo(282f, 359f, 336f, 317f);
        backHillPath.lineTo(336f, 382f);
        backHillPath.lineTo(146f, 382f);
        backHillPath.close();

        frontHillPath.moveTo(146f, 360f);
        frontHillPath.quadTo(196f, 331f, 246f, 355f);
        frontHillPath.quadTo(296f, 379f, 336f, 349f);
        frontHillPath.lineTo(336f, 382f);
        frontHillPath.lineTo(146f, 382f);
        frontHillPath.close();
    }

    private void startSunAnimation() {
        if (animator != null) return;
        animator = ValueAnimator.ofFloat(0f, 1f);
        animator.setDuration(2600L);
        animator.setRepeatCount(ValueAnimator.INFINITE);
        animator.setRepeatMode(ValueAnimator.RESTART);
        animator.setInterpolator(new LinearInterpolator());
        animator.addUpdateListener(anim -> {
            sunProgress = (Float) anim.getAnimatedValue();
            invalidate();
        });
        animator.start();
    }

    private void stopSunAnimation() {
        if (animator != null) {
            animator.cancel();
            animator = null;
        }
    }

    @Override
    protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        if (getVisibility() == VISIBLE) {
            startSunAnimation();
        }
    }

    @Override
    protected void onDetachedFromWindow() {
        stopSunAnimation();
        super.onDetachedFromWindow();
    }

    @Override
    protected void onVisibilityChanged(View changedView, int visibility) {
        super.onVisibilityChanged(changedView, visibility);
        if (visibility == VISIBLE && isAttachedToWindow()) {
            startSunAnimation();
        } else {
            stopSunAnimation();
        }
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        int w = getWidth();
        int h = getHeight();
        if (w <= 0 || h <= 0) return;

        float scale = Math.min(w, h) / VB_SIZE;
        float offsetX = (w - VB_SIZE * scale) * 0.5f;
        float offsetY = (h - VB_SIZE * scale) * 0.5f;

        canvas.save();
        canvas.translate(offsetX, offsetY);
        canvas.scale(scale, scale);
        canvas.translate(-VB_LEFT, -VB_TOP);

        // 1. Sunset sky layer inside the TV screen
        canvas.drawRect(screenRect, skyPaint);

        // 2. Yellow sun dot moving left-to-right in a rising/setting arc behind hills, cloud, and TV frame
        canvas.save();
        canvas.clipRect(screenRect);
        float sunX = 132f + 218f * sunProgress;
        float arc = (float) Math.sin(sunProgress * Math.PI);
        float sunY = 356f - 82f * arc;
        fillPaint.setColor(0xFFFDE047);
        canvas.drawCircle(sunX, sunY, 17f, fillPaint);

        // 3. Cloud & horizon hills layered in front of the sun
        fillPaint.setColor(0x8CFDE7C8);
        canvas.drawRoundRect(cloudRect, 6f, 6f, fillPaint);

        fillPaint.setColor(0xFF6A5A9E);
        canvas.drawPath(backHillPath, fillPaint);

        fillPaint.setColor(0xFF33295C);
        canvas.drawPath(frontHillPath, fillPaint);
        canvas.restore();

        // 4. Retro TV outer housing & frame in front of the clipped screen edges
        fillPaint.setColor(0xFF8A9CC2);
        canvas.drawPath(topPath, fillPaint);

        fillPaint.setColor(0xFF34415C);
        canvas.drawPath(sidePath, fillPaint);

        fillPaint.setColor(0xFF4A5A7A);
        canvas.drawPath(frontBezelPath, fillPaint);

        // 5. Antennas & base
        canvas.drawLine(248f, 200f, 194f, 102f, strokePaint);
        canvas.drawLine(276f, 200f, 330f, 102f, strokePaint);
        fillPaint.setColor(0xFF5F7096);
        canvas.drawOval(baseRect, fillPaint);

        canvas.restore();
    }
}
`;
  fs.writeFileSync(splashLogoViewPath, splashLogoViewJava, 'utf8');
  console.log('Generated RetroTvSplashLogoView.java.');

  const mainActivityPath = path.join(javaPkgDir, 'MainActivity.java');
  const mainActivityJava = `package com.ambient.tvlauncher;

import android.app.ActionBar;
import android.content.ComponentCallbacks2;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    private static final String LOG_TAG = "AmbientTV";
    private static final String WEBVIEW_CONSOLE_TAG = "AmbientTVWebView";
    private static final String PREFS_NAME = "ambient_tv_prefs";
    private static final String KEY_PREVENT_STOCK_AMBIENT = "prevent_stock_ambient_mode";
    private static final int LAUNCHER_BG_COLOR = 0xFF050608;
    private static final long OK_LONG_PRESS_MS = 420L;
    private static final long NATIVE_BOOT_WATCHDOG_MS = 3000L;

    private final Handler okHandler = new Handler(Looper.getMainLooper());
    private final Handler bootHandler = new Handler(Looper.getMainLooper());
    private boolean okLongPressTriggered = false;
    private boolean interceptingBridgeContentView = false;
    private volatile boolean reactReady = false;
    private volatile boolean jsFallbackActive = false;
    private volatile boolean activityStopped = false;
    private volatile boolean rendererEvictedInBackground = false;
    private boolean bridgeInitFailed = false;
    private volatile String lastWebViewError = null;
    private volatile long nativeDpadSeq = 0L;
    private volatile long jsAckedDpadSeq = 0L;
    private Runnable pendingDpadFallbackRunnable = null;

    private FrameLayout rootHost = null;
    private FrameLayout webViewHost = null;
    private View splashOverlay = null;
    private View nativeFallbackView = null;
    private TextView fallbackTitleView = null;
    private TextView fallbackSubtitleView = null;
    private Button primaryFallbackBtn = null;

    private final Runnable bootWatchdogRunnable = () -> {
        if (reactReady || jsFallbackActive || isFinishing() || isDestroyed()) {
            return;
        }
        if (!bridgeInitFailed && getBridge() != null && getBridge().getWebView() != null) {
            final WebView wv = getBridge().getWebView();
            try {
                wv.evaluateJavascript(
                    "(function(){ return String(Boolean(window.__AMBIENT_TV_MOUNTED__)) + '|' + String(Boolean(window.__AMBIENT_TV_FALLBACK_SHOWN__)); })()",
                    value -> {
                        if (isFinishing() || isDestroyed() || reactReady) {
                            return;
                        }
                        if (value != null && value.contains("true|")) {
                            Log.i(LOG_TAG, "Watchdog confirmed __AMBIENT_TV_MOUNTED__ via evaluateJavascript.");
                            reactReady = true;
                            hideNativeHomeFallback();
                            revealWebViewAndDismissSplash(true);
                            return;
                        }
                        if (value != null && value.contains("|true")) {
                            Log.w(LOG_TAG, "Watchdog detected JS fallback overlay is active.");
                            jsFallbackActive = true;
                            revealWebViewAndDismissSplash(false);
                            return;
                        }
                        showBootTimeoutSafeHome();
                    }
                );
                return;
            } catch (Throwable ex) {
                Log.e(LOG_TAG, "Watchdog JS readiness probe failed", ex);
                lastWebViewError = ex.getClass().getSimpleName() + ": " + ex.getMessage();
            }
        }
        showBootTimeoutSafeHome();
    };

    private final Runnable okLongPressRunnable = () -> {
        okLongPressTriggered = true;
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().post(() ->
                getBridge().getWebView().evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('tv-hardware-ok-longpress'));",
                    null
                )
            );
        }
    };

    private class AmbientWebChromeClient extends BridgeWebChromeClient {
        AmbientWebChromeClient(Bridge bridge) {
            super(bridge);
        }

        @Override
        public boolean onConsoleMessage(ConsoleMessage consoleMessage) {
            if (consoleMessage != null) {
                String msgText = consoleMessage.message() != null ? consoleMessage.message() : "";
                String source = consoleMessage.sourceId() != null ? consoleMessage.sourceId() : "webview";
                int line = consoleMessage.lineNumber();
                String formatted = source + ":" + line + " - " + msgText;
                ConsoleMessage.MessageLevel level = consoleMessage.messageLevel();
                if (level == ConsoleMessage.MessageLevel.ERROR) {
                    Log.e(WEBVIEW_CONSOLE_TAG, formatted);
                    lastWebViewError = msgText.isEmpty() ? formatted : msgText;
                } else if (level == ConsoleMessage.MessageLevel.WARNING) {
                    Log.w(WEBVIEW_CONSOLE_TAG, formatted);
                } else if (level == ConsoleMessage.MessageLevel.TIP) {
                    Log.d(WEBVIEW_CONSOLE_TAG, formatted);
                } else {
                    Log.i(WEBVIEW_CONSOLE_TAG, formatted);
                }
            }
            return super.onConsoleMessage(consoleMessage);
        }
    }

    private class AmbientHomeGuard {
        @JavascriptInterface
        public void notifyReactMounted() {
            onWebViewReadySignal("notifyReactMounted");
        }

        @JavascriptInterface
        public void notifyReady() {
            onWebViewReadySignal("notifyReady");
        }

        @JavascriptInterface
        public void notifyJsFallbackActive() {
            Log.w(LOG_TAG, "JS fallback active signal received from WebView.");
            jsFallbackActive = true;
            runOnUiThread(() -> {
                bootHandler.removeCallbacks(bootWatchdogRunnable);
                revealWebViewAndDismissSplash(false);
            });
        }

        @JavascriptInterface
        public void openSystemSettings() {
            runOnUiThread(() -> launchTvSystemSettingsSafe());
        }

        @JavascriptInterface
        public void openHomeChooser() {
            runOnUiThread(() -> launchHomeChooserSafe());
        }

        @JavascriptInterface
        public void reloadLauncher() {
            runOnUiThread(() -> retryLauncherLoad());
        }

        @JavascriptInterface
        public void notifyDpadHandled() {
            jsAckedDpadSeq = nativeDpadSeq;
        }
    }

    private void onWebViewReadySignal(String source) {
        Log.i(LOG_TAG, "WebView ready signal received (" + source + ")");
        reactReady = true;
        jsFallbackActive = false;
        runOnUiThread(() -> {
            bootHandler.removeCallbacks(bootWatchdogRunnable);
            hideNativeHomeFallback();
            revealWebViewAndDismissSplash(true);
        });
    }

    private void showBootTimeoutSafeHome() {
        String appUrl = getBridge() != null ? getBridge().getAppUrl() : "https://localhost";
        String detail = "WebView did not fire a ready event within 3 seconds.\\nSource: " + appUrl;
        if (lastWebViewError != null && !lastWebViewError.trim().isEmpty()) {
            detail += "\\nDetails: " + lastWebViewError.trim();
        }
        Log.e(LOG_TAG, "3s boot watchdog triggered Safe Home: " + detail.replace("\\n", " | "));
        showNativeHomeFallback("WebView failed to load", detail);
    }

    private boolean isOkKeyCode(int keyCode) {
        return keyCode == KeyEvent.KEYCODE_DPAD_CENTER
            || keyCode == KeyEvent.KEYCODE_ENTER
            || keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER;
    }

    private boolean isHomeKeyCode(int keyCode) {
        return keyCode == KeyEvent.KEYCODE_HOME;
    }

    private boolean isSettingsKeyCode(int keyCode) {
        return keyCode == KeyEvent.KEYCODE_SETTINGS
            || keyCode == KeyEvent.KEYCODE_MENU
            || keyCode == KeyEvent.KEYCODE_TV_CONTENTS_MENU
            || keyCode == KeyEvent.KEYCODE_TV_MEDIA_CONTEXT_MENU
            || keyCode == KeyEvent.KEYCODE_BOOKMARK;
    }

    private String mapDpadDirection(int keyCode) {
        switch (keyCode) {
            case KeyEvent.KEYCODE_DPAD_UP:
                return "up";
            case KeyEvent.KEYCODE_DPAD_DOWN:
                return "down";
            case KeyEvent.KEYCODE_DPAD_LEFT:
                return "left";
            case KeyEvent.KEYCODE_DPAD_RIGHT:
                return "right";
            default:
                return null;
        }
    }

    private int dp(int value) {
        return Math.round(
            TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
            )
        );
    }

    private void applySolidWindowBackground() {
        try {
            if (getWindow() != null) {
                getWindow().setBackgroundDrawable(new ColorDrawable(LAUNCHER_BG_COLOR));
                View decor = getWindow().getDecorView();
                if (decor != null) {
                    decor.setBackgroundColor(LAUNCHER_BG_COLOR);
                }
            }
            View content = findViewById(android.R.id.content);
            if (content != null) {
                content.setBackgroundColor(LAUNCHER_BG_COLOR);
            }
        } catch (Throwable ignored) {
            // Best-effort background enforcement
        }
    }

    private void hideActionBars() {
        try {
            if (getSupportActionBar() != null) {
                getSupportActionBar().hide();
            }
        } catch (Throwable ignored) {
            // Support ActionBar already absent
        }
        try {
            ActionBar platformBar = getActionBar();
            if (platformBar != null) {
                platformBar.hide();
            }
        } catch (Throwable ignored) {
            // Platform ActionBar already absent
        }
    }

    private void applyImmersiveFullscreenMode() {
        hideActionBars();
        try {
            Window window = getWindow();
            if (window == null) return;

            window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
            window.addFlags(WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS);
            WindowCompat.setDecorFitsSystemWindows(window, false);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                WindowManager.LayoutParams lp = window.getAttributes();
                lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                window.setAttributes(lp);
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                WindowInsetsController controller = window.getInsetsController();
                if (controller != null) {
                    controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                    controller.setSystemBarsBehavior(
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    );
                }
            } else {
                View decorView = window.getDecorView();
                if (decorView != null) {
                    @SuppressWarnings("deprecation")
                    int flags = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN;
                    decorView.setSystemUiVisibility(flags);
                }
            }
        } catch (Throwable ignored) {
            // Best-effort fullscreen flags across Android TV builds
        }
    }

    private void scheduleBootWatchdog() {
        bootHandler.removeCallbacks(bootWatchdogRunnable);
        if (!reactReady && !jsFallbackActive) {
            bootHandler.postDelayed(bootWatchdogRunnable, NATIVE_BOOT_WATCHDOG_MS);
        }
    }

    private void ensureWebViewFocus() {
        if (nativeFallbackView != null || splashOverlay != null) {
            return;
        }
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        final WebView wv = getBridge().getWebView();
        wv.setFocusable(true);
        wv.setFocusableInTouchMode(true);
        if (!wv.hasFocus()) {
            wv.requestFocus();
        }
    }

    private void revealWebViewAndDismissSplash(boolean notifyVisibleEvent) {
        if (webViewHost != null) {
            webViewHost.setAlpha(1f);
        }
        dismissNativeSplash();
        ensureWebViewFocus();
        if (getBridge() != null && getBridge().getWebView() != null) {
            final WebView wv = getBridge().getWebView();
            wv.post(() -> {
                ensureWebViewFocus();
                if (notifyVisibleEvent) {
                    wv.evaluateJavascript(
                        "document.documentElement.classList.remove('tv-launching');window.dispatchEvent(new CustomEvent('tv-webview-visible'));",
                        null
                    );
                }
            });
        }
    }

    private void dismissNativeSplash() {
        final View overlay = splashOverlay;
        if (overlay == null) return;
        splashOverlay = null;
        try {
            overlay.setClickable(false);
            overlay.setFocusable(false);
            overlay.animate()
                .alpha(0f)
                .setDuration(180L)
                .withEndAction(() -> {
                    if (rootHost != null) {
                        rootHost.removeView(overlay);
                    }
                    ensureWebViewFocus();
                })
                .start();
        } catch (Throwable ignored) {
            if (rootHost != null) {
                rootHost.removeView(overlay);
            }
            ensureWebViewFocus();
        }
    }

    private StateListDrawable createFallbackButtonBackground() {
        GradientDrawable focused = new GradientDrawable();
        focused.setColor(0xFF232C3F);
        focused.setCornerRadius(dp(14));
        focused.setStroke(dp(2), Color.WHITE);

        GradientDrawable normal = new GradientDrawable();
        normal.setColor(0xFF141923);
        normal.setCornerRadius(dp(14));
        normal.setStroke(dp(1), 0x33FFFFFF);

        StateListDrawable states = new StateListDrawable();
        states.addState(new int[] { android.R.attr.state_focused }, focused);
        states.addState(new int[] { android.R.attr.state_pressed }, focused);
        states.addState(new int[] { android.R.attr.state_selected }, focused);
        states.addState(new int[] {}, normal);
        return states;
    }

    private Button buildFallbackButton(String label, Runnable onClick) {
        Button btn = new Button(this);
        btn.setText(label);
        btn.setAllCaps(false);
        btn.setTextColor(Color.WHITE);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        btn.setFocusable(true);
        btn.setFocusableInTouchMode(true);
        btn.setBackground(createFallbackButtonBackground());
        btn.setPadding(dp(24), dp(14), dp(24), dp(14));
        btn.setOnClickListener(v -> onClick.run());
        return btn;
    }

    private void showNativeHomeFallback(String headline, String reason) {
        if (isFinishing() || isDestroyed()) return;
        applySolidWindowBackground();
        dismissNativeSplash();

        ViewGroup host = rootHost != null ? rootHost : findViewById(android.R.id.content);
        if (host == null) return;

        if (nativeFallbackView != null) {
            if (fallbackTitleView != null && headline != null) {
                fallbackTitleView.setText(headline);
            }
            if (fallbackSubtitleView != null && reason != null) {
                fallbackSubtitleView.setText(reason);
            }
            if (primaryFallbackBtn != null) {
                primaryFallbackBtn.requestFocus();
            }
            return;
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(LAUNCHER_BG_COLOR);
        root.setPadding(dp(48), dp(40), dp(48), dp(40));
        root.setLayoutParams(new ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(0xFF0E121B);
        cardBg.setCornerRadius(dp(24));
        cardBg.setStroke(dp(1), 0x26FFFFFF);
        card.setBackground(cardBg);
        card.setPadding(dp(36), dp(32), dp(36), dp(32));
        LinearLayout.LayoutParams cardParams = new LinearLayout.LayoutParams(
            dp(580),
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        root.addView(card, cardParams);

        TextView badge = new TextView(this);
        badge.setText("Ambient TV Launcher · Safe Home");
        badge.setTextColor(0xFFFCA5A5);
        badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        badge.setGravity(Gravity.CENTER);
        card.addView(badge);

        TextView title = new TextView(this);
        title.setText(headline != null ? headline : "WebView failed to load");
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        titleParams.topMargin = dp(8);
        card.addView(title, titleParams);

        TextView subtitle = new TextView(this);
        subtitle.setText(reason);
        subtitle.setTextColor(0xCCF8FAFC);
        subtitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        subtitle.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams subParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        subParams.topMargin = dp(12);
        subParams.bottomMargin = dp(24);
        card.addView(subtitle, subParams);

        LinearLayout.LayoutParams btnParams = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        btnParams.topMargin = dp(10);

        Button retryBtn = buildFallbackButton("Retry Home Screen", this::retryLauncherLoad);
        Button settingsBtn = buildFallbackButton("Open Android TV Settings", this::launchTvSystemSettingsSafe);
        Button homeBtn = buildFallbackButton("Switch Default Home App", this::launchHomeChooserSafe);

        card.addView(retryBtn, new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        ));
        card.addView(settingsBtn, btnParams);
        card.addView(homeBtn, new LinearLayout.LayoutParams(btnParams));

        host.addView(root);
        nativeFallbackView = root;
        fallbackTitleView = title;
        fallbackSubtitleView = subtitle;
        primaryFallbackBtn = retryBtn;
        retryBtn.requestFocus();
    }

    private void hideNativeHomeFallback() {
        if (nativeFallbackView == null) return;
        try {
            ViewGroup parent = (ViewGroup) nativeFallbackView.getParent();
            if (parent != null) {
                parent.removeView(nativeFallbackView);
            }
        } catch (Throwable ignored) {
            // Ignore detachment errors
        }
        nativeFallbackView = null;
        fallbackTitleView = null;
        fallbackSubtitleView = null;
        primaryFallbackBtn = null;
    }

    private void retryLauncherLoad() {
        Log.i(LOG_TAG, "Retrying launcher WebView load...");
        reactReady = false;
        jsFallbackActive = false;
        lastWebViewError = null;
        hideNativeHomeFallback();
        if (!bridgeInitFailed && getBridge() != null && getBridge().getWebView() != null) {
            try {
                if (webViewHost != null) {
                    webViewHost.setAlpha(0f);
                }
                scheduleBootWatchdog();
                getBridge().reload();
                return;
            } catch (Throwable ex) {
                Log.e(LOG_TAG, "WebView reload failed", ex);
                lastWebViewError = ex.getClass().getSimpleName() + ": " + ex.getMessage();
            }
        }
        try {
            recreate();
        } catch (Throwable ex) {
            Log.e(LOG_TAG, "Activity recreate failed", ex);
            showNativeHomeFallback("WebView failed to load", "Unable to reload WebView right now. Try Android TV Settings or switch Home apps.");
        }
    }

    private void launchTvSystemSettingsSafe() {
        PackageManager pm = getPackageManager();
        Intent[] candidates = new Intent[] {
            new Intent(Settings.ACTION_SETTINGS).setPackage("com.android.tv.settings"),
            new Intent(Settings.ACTION_SETTINGS),
        };
        for (Intent intent : candidates) {
            try {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (intent.resolveActivity(pm) != null) {
                    startActivity(intent);
                    return;
                }
            } catch (Throwable ignored) {
                // Try fallback
            }
        }
    }

    private void launchHomeChooserSafe() {
        PackageManager pm = getPackageManager();
        java.util.List<Intent> candidates = new java.util.ArrayList<>();
        candidates.add(new Intent(Settings.ACTION_HOME_SETTINGS));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            candidates.add(new Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS));
        }
        candidates.add(new Intent(Settings.ACTION_SETTINGS).setPackage("com.android.tv.settings"));
        candidates.add(new Intent(Settings.ACTION_SETTINGS));
        for (Intent intent : candidates) {
            try {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (intent.resolveActivity(pm) != null) {
                    startActivity(intent);
                    return;
                }
            } catch (Throwable ignored) {
                // Try fallback
            }
        }
    }

    private void buildSplashAndWebViewHost() {
        rootHost = new FrameLayout(this);
        rootHost.setBackgroundColor(LAUNCHER_BG_COLOR);
        rootHost.setFocusable(false);
        rootHost.setFocusableInTouchMode(false);
        rootHost.setDescendantFocusability(ViewGroup.FOCUS_AFTER_DESCENDANTS);
        rootHost.setLayoutParams(new ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        webViewHost = new FrameLayout(this);
        webViewHost.setBackgroundColor(LAUNCHER_BG_COLOR);
        webViewHost.setAlpha(0f);
        webViewHost.setFocusable(false);
        webViewHost.setFocusableInTouchMode(false);
        webViewHost.setDescendantFocusability(ViewGroup.FOCUS_AFTER_DESCENDANTS);
        rootHost.addView(webViewHost, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        try {
            LayoutInflater.from(this).inflate(
                com.getcapacitor.android.R.layout.capacitor_bridge_layout_main,
                webViewHost,
                true
            );
            WebView wv = webViewHost.findViewById(com.getcapacitor.android.R.id.webview);
            if (wv != null) {
                wv.setBackgroundColor(LAUNCHER_BG_COLOR);
                wv.setLayerType(View.LAYER_TYPE_HARDWARE, null);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    wv.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);
                }
                wv.setFocusable(true);
                wv.setFocusableInTouchMode(true);
                // Attach JS bridge interface BEFORE Bridge.loadWebView() calls webView.loadUrl()
                wv.addJavascriptInterface(new AmbientHomeGuard(), "AmbientHomeGuard");
                Log.i(LOG_TAG, "Attached AmbientHomeGuard interface before Bridge load.");
            } else {
                bridgeInitFailed = true;
                lastWebViewError = "Capacitor WebView element (R.id.webview) missing after layout inflate.";
                Log.e(LOG_TAG, lastWebViewError);
            }
        } catch (Throwable ex) {
            bridgeInitFailed = true;
            lastWebViewError = ex.getClass().getSimpleName() + ": " + ex.getMessage();
            Log.e(LOG_TAG, "Failed to inflate capacitor_bridge_layout_main", ex);
        }

        splashOverlay = LayoutInflater.from(this).inflate(
            R.layout.native_tv_splash,
            rootHost,
            false
        );
        rootHost.addView(splashOverlay, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        ));

        super.setContentView(rootHost);
        applySolidWindowBackground();
    }

    @Override
    public void setContentView(int layoutResID) {
        if (interceptingBridgeContentView && layoutResID == com.getcapacitor.android.R.layout.capacitor_bridge_layout_main) {
            buildSplashAndWebViewHost();
            return;
        }
        super.setContentView(layoutResID);
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        setTheme(R.style.AppTheme_NoActionBar);
        try {
            supportRequestWindowFeature(Window.FEATURE_NO_TITLE);
        } catch (Throwable ignored) {
            // Theme already sets windowNoTitle
        }
        applySolidWindowBackground();
        try {
            if (getWindow() != null) {
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED);
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS);
            }
        } catch (Throwable ignored) {
            // Pre-super fullscreen flags best-effort
        }
        registerPlugin(TvSystemSettingsPlugin.class);
        registerPlugin(TvAppsPlugin.class);

        interceptingBridgeContentView = true;
        try {
            super.onCreate(savedInstanceState);
        } catch (Throwable ex) {
            bridgeInitFailed = true;
            lastWebViewError = ex.getClass().getSimpleName() + ": " + ex.getMessage();
            Log.e(LOG_TAG, "BridgeActivity.onCreate failed", ex);
        } finally {
            interceptingBridgeContentView = false;
        }

        if (rootHost == null) {
            buildSplashAndWebViewHost();
        }
        applyImmersiveFullscreenMode();
        applyKeepScreenOnPreference();

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (nativeFallbackView != null || splashOverlay != null) {
                    return;
                }
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().post(() ->
                        getBridge().getWebView().evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('tv-hardware-back'));",
                            null
                        )
                    );
                }
            }
        });

        if (bridgeInitFailed || getBridge() == null || getBridge().getWebView() == null) {
            String detail = lastWebViewError != null
                ? lastWebViewError
                : "WebView bridge did not initialize cleanly on this TV.";
            Log.e(LOG_TAG, "Entering Safe Home directly from onCreate: " + detail);
            showNativeHomeFallback("WebView failed to load", detail);
            return;
        }

        final WebView wv = getBridge().getWebView();
        wv.setLayerType(View.LAYER_TYPE_HARDWARE, null);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            wv.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);
        }
        Log.i(LOG_TAG, "Bridge ready in onCreate. appUrl=" + getBridge().getAppUrl());

        // Subclass BridgeWebChromeClient while still in CREATED state to forward console logs to Logcat
        wv.setWebChromeClient(new AmbientWebChromeClient(getBridge()));

        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public void onPageStarted(WebView view) {
                Log.i(LOG_TAG, "WebView onPageStarted: " + view.getUrl());
            }

            @Override
            public void onPageCommitVisible(WebView view, String url) {
                Log.i(LOG_TAG, "WebView onPageCommitVisible: " + url);
            }

            @Override
            public void onPageLoaded(WebView view) {
                Log.i(LOG_TAG, "WebView onPageLoaded: " + view.getUrl());
                if (!reactReady && !jsFallbackActive && view != null) {
                    view.evaluateJavascript(
                        "Boolean(window.__AMBIENT_TV_MOUNTED__)",
                        value -> {
                            if ("true".equals(value) && !reactReady) {
                                onWebViewReadySignal("onPageLoaded-probe");
                            }
                        }
                    );
                }
            }

            @Override
            public void onReceivedError(WebView view) {
                Log.e(LOG_TAG, "WebView onReceivedError: " + (view != null ? view.getUrl() : "null"));
                if (lastWebViewError == null) {
                    lastWebViewError = "WebView reported a resource loading error.";
                }
            }

            @Override
            public void onReceivedHttpError(WebView view) {
                Log.e(LOG_TAG, "WebView onReceivedHttpError: " + (view != null ? view.getUrl() : "null"));
                if (lastWebViewError == null) {
                    lastWebViewError = "WebView reported an HTTP loading error.";
                }
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                boolean didCrash = detail != null && detail.didCrash();
                Log.w(LOG_TAG, "WebView render process gone (didCrash=" + didCrash + ", stopped=" + activityStopped + ").");
                if (activityStopped || !didCrash) {
                    rendererEvictedInBackground = true;
                    if (!activityStopped && !isFinishing() && !isDestroyed()) {
                        runOnUiThread(() -> {
                            rendererEvictedInBackground = false;
                            try {
                                recreate();
                            } catch (Throwable ex) {
                                Log.e(LOG_TAG, "Recreate after renderer eviction failed", ex);
                                lastWebViewError = "WebView renderer closed.";
                                showNativeHomeFallback(
                                    "WebView failed to load",
                                    "The WebView renderer closed unexpectedly. Safe Home kept your launcher running."
                                );
                            }
                        });
                    }
                    return true;
                }
                lastWebViewError = "WebView renderer process closed unexpectedly.";
                runOnUiThread(() -> showNativeHomeFallback(
                    "WebView failed to load",
                    "The WebView renderer closed unexpectedly. Safe Home kept your launcher running."
                ));
                return true;
            }
        });

        scheduleBootWatchdog();
    }

    private void applyKeepScreenOnPreference() {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            boolean keepOn = prefs.getBoolean(KEY_PREVENT_STOCK_AMBIENT, true);
            Window window = getWindow();
            if (window != null) {
                if (keepOn) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            }
        } catch (Throwable ignored) {
            // Keep screen on preference fallback
        }
    }

    @Override
    public void onStart() {
        super.onStart();
        activityStopped = false;
    }

    @Override
    public void onResume() {
        super.onResume();
        activityStopped = false;
        if (rendererEvictedInBackground) {
            rendererEvictedInBackground = false;
            Log.i(LOG_TAG, "Recreating MainActivity after background WebView eviction.");
            try {
                recreate();
                return;
            } catch (Throwable ex) {
                Log.e(LOG_TAG, "Recreate on resume failed", ex);
            }
        }
        applyImmersiveFullscreenMode();
        ensureWebViewFocus();
        applyKeepScreenOnPreference();
    }

    @Override
    public void onPause() {
        okHandler.removeCallbacks(okLongPressRunnable);
        if (pendingDpadFallbackRunnable != null) {
            okHandler.removeCallbacks(pendingDpadFallbackRunnable);
        }
        super.onPause();
    }

    @Override
    public void onStop() {
        activityStopped = true;
        super.onStop();
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().clearCache(false);
            }
        } catch (Throwable ignored) {
            // Best-effort in-memory cache trim when backgrounded
        }
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().clearCache(false);
                }
            } catch (Throwable ignored) {
                // Best-effort memory trim
            }
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveFullscreenMode();
            ensureWebViewFocus();
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        applyImmersiveFullscreenMode();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        try {
            super.onNewIntent(intent);
        } catch (Throwable ignored) {
            // Keep Home alive on re-entry
        }
        if (intent != null) {
            setIntent(intent);
        }
        applyImmersiveFullscreenMode();
        if (nativeFallbackView != null && primaryFallbackBtn != null) {
            primaryFallbackBtn.requestFocus();
        } else {
            ensureWebViewFocus();
            boolean isHomeIntent = intent == null
                || intent.hasCategory(Intent.CATEGORY_HOME)
                || intent.hasCategory("android.intent.category.LEANBACK_HOME")
                || Intent.ACTION_MAIN.equals(intent.getAction());
            if (isHomeIntent && splashOverlay == null && getBridge() != null && getBridge().getWebView() != null) {
                final WebView wv = getBridge().getWebView();
                wv.post(() ->
                    wv.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('tv-hardware-home'));",
                        null
                    )
                );
            }
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (nativeFallbackView != null) {
            return super.dispatchKeyEvent(event);
        }
        if (splashOverlay != null) {
            return true;
        }
        final WebView wv = getBridge() != null ? getBridge().getWebView() : null;
        if (wv != null && !wv.hasFocus()) {
            wv.requestFocus();
        }
        if (isHomeKeyCode(event.getKeyCode())) {
            int action = event.getAction();
            if (action == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0 && wv != null) {
                Log.d(LOG_TAG, "Hardware Home key pressed (keyCode=" + event.getKeyCode() + "); returning to Home.");
                wv.post(() ->
                    wv.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('tv-hardware-home'));",
                        null
                    )
                );
            }
            return true;
        }
        if (isSettingsKeyCode(event.getKeyCode())) {
            int action = event.getAction();
            if (action == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0 && wv != null) {
                Log.d(LOG_TAG, "Hardware Settings key pressed (keyCode=" + event.getKeyCode() + "); opening Launcher Settings.");
                wv.post(() ->
                    wv.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('tv-hardware-settings'));",
                        null
                    )
                );
            }
            return true;
        }
        if (isOkKeyCode(event.getKeyCode())) {
            int action = event.getAction();
            if (action == KeyEvent.ACTION_DOWN) {
                if (event.getRepeatCount() == 0) {
                    okHandler.removeCallbacks(okLongPressRunnable);
                    okLongPressTriggered = false;
                    okHandler.postDelayed(okLongPressRunnable, OK_LONG_PRESS_MS);
                } else if (okLongPressTriggered) {
                    return true;
                }
            } else if (action == KeyEvent.ACTION_UP) {
                okHandler.removeCallbacks(okLongPressRunnable);
                if (okLongPressTriggered) {
                    okLongPressTriggered = false;
                    if (wv != null) {
                        wv.post(() ->
                            wv.evaluateJavascript(
                                "window.dispatchEvent(new CustomEvent('tv-hardware-ok-longpress-end'));",
                                null
                            )
                        );
                    }
                    return true;
                }
            }
        }
        final String dpadDir =
            event.getAction() == KeyEvent.ACTION_DOWN
                ? mapDpadDirection(event.getKeyCode())
                : null;
        final long expectedDpadSeq = dpadDir != null ? ++nativeDpadSeq : 0L;
        if (dpadDir != null && wv != null) {
            if (pendingDpadFallbackRunnable != null) {
                okHandler.removeCallbacks(pendingDpadFallbackRunnable);
            }
            pendingDpadFallbackRunnable = () -> {
                if (isFinishing() || isDestroyed() || nativeFallbackView != null || splashOverlay != null) {
                    return;
                }
                if (jsAckedDpadSeq < expectedDpadSeq && getBridge() != null && getBridge().getWebView() != null) {
                    final WebView activeWv = getBridge().getWebView();
                    Log.d(LOG_TAG, "WebView dropped DPAD " + dpadDir + "; dispatching fallback event.");
                    activeWv.evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('tv-hardware-dpad',{detail:'" + dpadDir + "'}));",
                        null
                    );
                }
            };
            okHandler.postDelayed(pendingDpadFallbackRunnable, 35L);
        }

        boolean handled = super.dispatchKeyEvent(event);
        if (!handled && wv != null) {
            if (!wv.hasFocus()) {
                wv.requestFocus();
            }
            handled = wv.dispatchKeyEvent(event);
        }
        return handled;
    }

    @Override
    public void onDestroy() {
        if (pendingDpadFallbackRunnable != null) {
            okHandler.removeCallbacks(pendingDpadFallbackRunnable);
        }
        okHandler.removeCallbacks(okLongPressRunnable);
        bootHandler.removeCallbacks(bootWatchdogRunnable);
        super.onDestroy();
    }
}
`;
  fs.writeFileSync(mainActivityPath, mainActivityJava, 'utf8');
  console.log('Generated MainActivity.java with native splash, Logcat WebView console forwarding & 3s Safe Home fail-safe.');
}

// Generate Android adaptive launcher icon & 16:9 TV banner VectorDrawables from user SVG logo
const resDir = path.resolve(process.cwd(), 'android/app/src/main/res');
if (fs.existsSync(resDir)) {
  const xmlDir = path.join(resDir, 'xml');
  fs.mkdirSync(xmlDir, { recursive: true });
  const filePathsPath = path.join(xmlDir, 'file_paths.xml');
  const defaultFilePathsXml = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <external-path name="my_images" path="." />
    <cache-path name="my_cache_images" path="." />
    <cache-path name="apk_updates" path="updates/" />
</paths>
`;
  if (!fs.existsSync(filePathsPath)) {
    fs.writeFileSync(filePathsPath, defaultFilePathsXml, 'utf8');
  } else {
    let existingPaths = fs.readFileSync(filePathsPath, 'utf8');
    if (!existingPaths.includes('apk_updates')) {
      existingPaths = existingPaths.replace(
        '</paths>',
        '    <cache-path name="apk_updates" path="updates/" />\n</paths>'
      );
      fs.writeFileSync(filePathsPath, existingPaths, 'utf8');
    }
  }
  console.log('Configured FileProvider cache paths for APK self-updates.');

  const layoutDir = path.join(resDir, 'layout');
  fs.mkdirSync(layoutDir, { recursive: true });
  const nativeSplashLayoutXml = `<?xml version="1.0" encoding="utf-8"?>
<FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="#FF050608">

    <LinearLayout
        android:layout_width="wrap_content"
        android:layout_height="wrap_content"
        android:layout_gravity="center"
        android:gravity="center_horizontal"
        android:orientation="vertical"
        android:padding="24dp">

        <com.ambient.tvlauncher.RetroTvSplashLogoView
            android:id="@+id/splash_tv_logo"
            android:layout_width="168dp"
            android:layout_height="168dp" />

        <TextView
            android:id="@+id/splash_status_text"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginTop="18dp"
            android:text="Starting Ambient TV..."
            android:textColor="#99F8FAFC"
            android:textSize="13sp" />
    </LinearLayout>
</FrameLayout>
`;
  fs.writeFileSync(path.join(layoutDir, 'native_tv_splash.xml'), nativeSplashLayoutXml, 'utf8');
  console.log('Generated native_tv_splash.xml layout.');

  const drawableDir = path.join(resDir, 'drawable');
  const drawableV24Dir = path.join(resDir, 'drawable-v24');
  const mipmapAnyDpiDir = path.join(resDir, 'mipmap-anydpi-v26');
  fs.mkdirSync(drawableDir, { recursive: true });
  fs.mkdirSync(drawableV24Dir, { recursive: true });
  fs.mkdirSync(mipmapAnyDpiDir, { recursive: true });

  const logoShapesXml = `            <!-- TV top (lightest) -->
            <path
                android:fillColor="#FF8A9CC2"
                android:pathData="M116,222 L170,190 L414,190 L362,222 Z" />
            <!-- TV side (darkest) -->
            <path
                android:fillColor="#FF34415C"
                android:pathData="M362,222 L414,190 L414,366 L362,406 Z" />
            <!-- TV front (mid) -->
            <path
                android:fillColor="#FF4A5A7A"
                android:pathData="M116,222 H362 V406 H116 Z" />
            <!-- Screen sunset gradient -->
            <path android:pathData="M146,246 H336 V382 H146 Z">
                <aapt:attr name="android:fillColor">
                    <gradient
                        android:type="linear"
                        android:startX="146"
                        android:startY="246"
                        android:endX="146"
                        android:endY="382">
                        <item android:offset="0.0" android:color="#FFF6B58A" />
                        <item android:offset="0.55" android:color="#FFE0809A" />
                        <item android:offset="1.0" android:color="#FF8A6BB5" />
                    </gradient>
                </aapt:attr>
            </path>
            <!-- Clipped screen horizon elements -->
            <group>
                <clip-path android:pathData="M146,246 H336 V382 H146 Z" />
                <path
                    android:fillColor="#F2FDE7C8"
                    android:pathData="M288,274 A17,17 0 1 0 288,308 A17,17 0 1 0 288,274 Z" />
                <path
                    android:fillColor="#8CFDE7C8"
                    android:pathData="M202,273 H238 A6,6 0 0 1 244,279 A6,6 0 0 1 238,285 H202 A6,6 0 0 1 196,279 A6,6 0 0 1 202,273 Z" />
                <path
                    android:fillColor="#FF6A5A9E"
                    android:pathData="M146,338 Q190,299 236,329 Q282,359 336,317 V382 H146 Z" />
                <path
                    android:fillColor="#FF33295C"
                    android:pathData="M146,360 Q196,331 246,355 Q296,379 336,349 V382 H146 Z" />
            </group>
            <!-- Antennas -->
            <path
                android:fillColor="#00000000"
                android:strokeColor="#FF4A5A7A"
                android:strokeWidth="9"
                android:strokeLineCap="round"
                android:pathData="M248,200 L194,102" />
            <path
                android:fillColor="#00000000"
                android:strokeColor="#FF4A5A7A"
                android:strokeWidth="9"
                android:strokeLineCap="round"
                android:pathData="M276,200 L330,102" />
            <!-- Antenna base -->
            <path
                android:fillColor="#FF5F7096"
                android:pathData="M240,200 A22,6 0 1 0 284,200 A22,6 0 1 0 240,200 Z" />`;

  const icBackgroundXml = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="#FF0A0E17"
        android:pathData="M0,0 H108 V108 H0 Z" />
</vector>
`;

  const icForegroundXml = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:aapt="http://schemas.android.com/aapt"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <group
        android:translateX="21.625"
        android:translateY="21.625"
        android:scaleX="0.185"
        android:scaleY="0.185">
        <group
            android:translateX="-90"
            android:translateY="-78">
${logoShapesXml}
        </group>
    </group>
</vector>
`;

  const tvBannerXml = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:aapt="http://schemas.android.com/aapt"
    android:width="320dp"
    android:height="180dp"
    android:viewportWidth="320"
    android:viewportHeight="180">
    <path android:pathData="M0,0 H320 V180 H0 Z">
        <aapt:attr name="android:fillColor">
            <gradient
                android:type="linear"
                android:startX="0"
                android:startY="0"
                android:endX="320"
                android:endY="180">
                <item android:offset="0.0" android:color="#FF090D16" />
                <item android:offset="1.0" android:color="#FF151C2C" />
            </gradient>
        </aapt:attr>
    </path>
    <group
        android:translateX="98.05"
        android:translateY="28.05"
        android:scaleX="0.354"
        android:scaleY="0.354">
        <group
            android:translateX="-90"
            android:translateY="-78">
${logoShapesXml}
        </group>
    </group>
</vector>
`;

  const adaptiveIconXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
</adaptive-icon>
`;

  fs.writeFileSync(path.join(drawableDir, 'ic_launcher_background.xml'), icBackgroundXml, 'utf8');
  fs.writeFileSync(path.join(drawableDir, 'ic_launcher_foreground.xml'), icForegroundXml, 'utf8');
  fs.writeFileSync(path.join(drawableV24Dir, 'ic_launcher_foreground.xml'), icForegroundXml, 'utf8');
  fs.writeFileSync(path.join(drawableDir, 'tv_banner.xml'), tvBannerXml, 'utf8');
  fs.writeFileSync(path.join(mipmapAnyDpiDir, 'ic_launcher.xml'), adaptiveIconXml, 'utf8');
  fs.writeFileSync(path.join(mipmapAnyDpiDir, 'ic_launcher_round.xml'), adaptiveIconXml, 'utf8');
  console.log('Generated adaptive launcher icons & 16:9 tv_banner VectorDrawables.');

  // Generate crisp anti-aliased raster PNG launcher icons in mipmap-* (used as the APK file icon by Android & file managers)
  const crcTable = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[n] = c >>> 0;
    }
    return table;
  })();

  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };

  const makePngChunk = (type, data) => {
    const len = data.length;
    const chunk = Buffer.alloc(12 + len);
    chunk.writeUInt32BE(len, 0);
    chunk.write(type, 4, 4, 'ascii');
    if (len > 0) data.copy(chunk, 8);
    const crc = crc32(chunk.subarray(4, 8 + len));
    chunk.writeUInt32BE(crc, 8 + len);
    return chunk;
  };

  const encodeRgbaPng = (width, height, rgba) => {
    const stride = width * 4;
    const raw = Buffer.alloc((stride + 1) * height);
    for (let y = 0; y < height; y++) {
      const rowOffset = y * (stride + 1);
      raw[rowOffset] = 0;
      rgba.copy(raw, rowOffset + 1, y * stride, (y + 1) * stride);
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // RGBA
    const idat = zlib.deflateSync(raw, { level: 6 });
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    return Buffer.concat([
      sig,
      makePngChunk('IHDR', ihdr),
      makePngChunk('IDAT', idat),
      makePngChunk('IEND', Buffer.alloc(0)),
    ]);
  };

  const buildCurveLookup = (x0, y0, cx1, cy1, x1, y1, cx2, cy2, x2, y2) => {
    const minX = 146;
    const maxX = 336;
    const lut = new Float32Array(maxX - minX + 1);
    const samples = [];
    const steps = 160;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const omt = 1 - t;
      samples.push({
        x: omt * omt * x0 + 2 * omt * t * cx1 + t * t * x1,
        y: omt * omt * y0 + 2 * omt * t * cy1 + t * t * y1,
      });
    }
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const omt = 1 - t;
      samples.push({
        x: omt * omt * x1 + 2 * omt * t * cx2 + t * t * x2,
        y: omt * omt * y1 + 2 * omt * t * cy2 + t * t * y2,
      });
    }
    let idx = 0;
    for (let x = minX; x <= maxX; x++) {
      while (idx + 1 < samples.length && samples[idx + 1].x < x) idx++;
      const a = samples[idx];
      const b = samples[Math.min(idx + 1, samples.length - 1)];
      const span = b.x - a.x;
      const frac = span > 1e-4 ? Math.max(0, Math.min(1, (x - a.x) / span)) : 0;
      lut[x - minX] = a.y + (b.y - a.y) * frac;
    }
    return lut;
  };

  const sampleCurveLut = (lut, sx) => {
    const clamped = Math.max(146, Math.min(336, sx));
    const lo = Math.floor(clamped) - 146;
    const hi = Math.min(lut.length - 1, lo + 1);
    const f = clamped - Math.floor(clamped);
    return lut[lo] + (lut[hi] - lut[lo]) * f;
  };

  const backHillLut = buildCurveLookup(146, 338, 190, 299, 236, 329, 282, 359, 336, 317);
  const frontHillLut = buildCurveLookup(146, 360, 196, 331, 246, 355, 296, 379, 336, 349);

  const pointInConvexQuad = (px, py, pts) => {
    let pos = 0;
    let neg = 0;
    for (let i = 0; i < 4; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % 4];
      const cross = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]);
      if (cross >= 0) pos++;
      if (cross <= 0) neg++;
    }
    return pos === 4 || neg === 4;
  };

  const distToSegmentSq = (px, py, x1, y1, x2, y2) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq)) : 0;
    const nx = x1 + t * dx;
    const ny = y1 + t * dy;
    return (px - nx) * (px - nx) + (py - ny) * (py - ny);
  };

  const tvTopQuad = [[116, 222], [170, 190], [414, 190], [362, 222]];
  const tvSideQuad = [[362, 222], [414, 190], [414, 366], [362, 406]];

  const sampleSvgLogo = (sx, sy) => {
    // Antenna base ellipse
    const ex = (sx - 262) / 22;
    const ey = (sy - 200) / 6;
    if (ex * ex + ey * ey <= 1) return [95, 112, 150, 255];

    // Antennas (stroke-width 9 => radius 4.5)
    if (
      distToSegmentSq(sx, sy, 248, 200, 194, 102) <= 20.25 ||
      distToSegmentSq(sx, sy, 276, 200, 330, 102) <= 20.25
    ) {
      return [74, 90, 122, 255];
    }

    // Screen area
    if (sx >= 146 && sx <= 336 && sy >= 246 && sy <= 382) {
      const t = (sy - 246) / 136;
      let r;
      let g;
      let b;
      if (t <= 0.55) {
        const k = t / 0.55;
        r = 246 + (224 - 246) * k;
        g = 181 + (128 - 181) * k;
        b = 138 + (154 - 138) * k;
      } else {
        const k = (t - 0.55) / 0.45;
        r = 224 + (138 - 224) * k;
        g = 128 + (107 - 128) * k;
        b = 154 + (181 - 154) * k;
      }
      // Sun circle (288, 291, r=17) alpha 0.95
      const sdx = sx - 288;
      const sdy = sy - 291;
      if (sdx * sdx + sdy * sdy <= 289) {
        r = r * 0.05 + 253 * 0.95;
        g = g * 0.05 + 231 * 0.95;
        b = b * 0.05 + 200 * 0.95;
      }
      // Cloud rounded pill (196..244, 273..285, rx=6) alpha 0.55
      if (sx >= 196 && sx <= 244 && sy >= 273 && sy <= 285) {
        const cx = sx < 202 ? 202 : sx > 238 ? 238 : sx;
        const cy = 279;
        if ((sx - cx) * (sx - cx) + (sy - cy) * (sy - cy) <= 36) {
          r = r * 0.45 + 253 * 0.55;
          g = g * 0.45 + 231 * 0.55;
          b = b * 0.45 + 200 * 0.55;
        }
      }
      if (sy >= sampleCurveLut(frontHillLut, sx)) {
        return [51, 41, 92, 255];
      }
      if (sy >= sampleCurveLut(backHillLut, sx)) {
        return [106, 90, 158, 255];
      }
      return [Math.round(r), Math.round(g), Math.round(b), 255];
    }

    // TV front face
    if (sx >= 116 && sx <= 362 && sy >= 222 && sy <= 406) {
      return [74, 90, 122, 255];
    }
    // TV top face
    if (pointInConvexQuad(sx, sy, tvTopQuad)) {
      return [138, 156, 194, 255];
    }
    // TV side face
    if (pointInConvexQuad(sx, sy, tvSideQuad)) {
      return [52, 65, 92, 255];
    }
    return null;
  };

  const renderAmbientTvIconPng = (size, mode) => {
    const rgba = Buffer.alloc(size * size * 4);
    const subGrid = 3;
    const invSub = 1 / (subGrid * subGrid);
    const logoRatio = mode === 'foreground' ? 0.58 : mode === 'round' ? 0.72 : 0.76;
    const svgSize = 350;
    const logoPixelSpan = size * logoRatio;
    const logoOffset = (size - logoPixelSpan) / 2;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let sumA = 0;

        for (let syi = 0; syi < subGrid; syi++) {
          const py = y + (syi + 0.5) / subGrid;
          for (let sxi = 0; sxi < subGrid; sxi++) {
            const px = x + (sxi + 0.5) / subGrid;

            let bgAlpha = 0;
            if (mode === 'square') {
              const margin = size * 0.04;
              const radius = size * 0.21;
              const innerMin = margin + radius;
              const innerMax = size - margin - radius;
              if (px >= margin && px <= size - margin && py >= margin && py <= size - margin) {
                const cx = px < innerMin ? innerMin : px > innerMax ? innerMax : px;
                const cy = py < innerMin ? innerMin : py > innerMax ? innerMax : py;
                if ((px - cx) * (px - cx) + (py - cy) * (py - cy) <= radius * radius) {
                  bgAlpha = 1;
                }
              }
            } else if (mode === 'round') {
              const half = size * 0.5;
              const rMax = size * 0.46;
              const dx = px - half;
              const dy = py - half;
              if (dx * dx + dy * dy <= rMax * rMax) {
                bgAlpha = 1;
              }
            }

            const sx = 90 + ((px - logoOffset) / logoPixelSpan) * svgSize;
            const sy = 78 + ((py - logoOffset) / logoPixelSpan) * svgSize;
            const fg = sx >= 85 && sx <= 445 && sy >= 75 && sy <= 430 ? sampleSvgLogo(sx, sy) : null;

            if (fg) {
              sumR += fg[0];
              sumG += fg[1];
              sumB += fg[2];
              sumA += 255;
            } else if (bgAlpha > 0) {
              sumR += 10;
              sumG += 14;
              sumB += 23;
              sumA += 255;
            }
          }
        }

        const outIdx = (y * size + x) * 4;
        const alpha = Math.round(sumA * invSub);
        if (alpha > 0) {
          rgba[outIdx] = Math.round(sumR / (sumA / 255 || 1));
          rgba[outIdx + 1] = Math.round(sumG / (sumA / 255 || 1));
          rgba[outIdx + 2] = Math.round(sumB / (sumA / 255 || 1));
          rgba[outIdx + 3] = alpha;
        }
      }
    }
    return encodeRgbaPng(size, size, rgba);
  };

  const mipmapDensities = [
    { dir: 'mipmap-mdpi', iconSize: 48, fgSize: 108 },
    { dir: 'mipmap-hdpi', iconSize: 72, fgSize: 162 },
    { dir: 'mipmap-xhdpi', iconSize: 96, fgSize: 216 },
    { dir: 'mipmap-xxhdpi', iconSize: 144, fgSize: 324 },
    { dir: 'mipmap-xxxhdpi', iconSize: 192, fgSize: 432 },
  ];

  for (const density of mipmapDensities) {
    const mipDir = path.join(resDir, density.dir);
    fs.mkdirSync(mipDir, { recursive: true });
    fs.writeFileSync(
      path.join(mipDir, 'ic_launcher.png'),
      renderAmbientTvIconPng(density.iconSize, 'square')
    );
    fs.writeFileSync(
      path.join(mipDir, 'ic_launcher_round.png'),
      renderAmbientTvIconPng(density.iconSize, 'round')
    );
    fs.writeFileSync(
      path.join(mipDir, 'ic_launcher_foreground.png'),
      renderAmbientTvIconPng(density.fgSize, 'foreground')
    );
  }
  console.log('Generated mipmap-* raster PNG launcher icons for APK & legacy launchers.');

  // Replace default Capacitor splash.png bitmaps with custom dark Ambient TV logo splash screen
  const splashPngDirs = [
    'drawable',
    'drawable-land-mdpi',
    'drawable-land-hdpi',
    'drawable-land-xhdpi',
    'drawable-land-xxhdpi',
    'drawable-land-xxxhdpi',
    'drawable-port-mdpi',
    'drawable-port-hdpi',
    'drawable-port-xhdpi',
    'drawable-port-xxhdpi',
    'drawable-port-xxxhdpi',
  ];
  for (const dirName of splashPngDirs) {
    const legacySplash = path.join(resDir, dirName, 'splash.png');
    if (fs.existsSync(legacySplash)) {
      fs.unlinkSync(legacySplash);
    }
  }

  const splashLogoXml = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:aapt="http://schemas.android.com/aapt"
    android:width="148dp"
    android:height="148dp"
    android:viewportWidth="350"
    android:viewportHeight="350">
    <group
        android:translateX="-90"
        android:translateY="-78">
${logoShapesXml}
    </group>
</vector>
`;

  const splashLayerXml = `<?xml version="1.0" encoding="utf-8"?>
<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
    <item>
        <shape android:shape="rectangle">
            <solid android:color="#FF050608" />
        </shape>
    </item>
    <item
        android:width="148dp"
        android:height="148dp"
        android:gravity="center"
        android:drawable="@drawable/splash_logo" />
</layer-list>
`;

  fs.writeFileSync(path.join(drawableDir, 'splash_logo.xml'), splashLogoXml, 'utf8');
  fs.writeFileSync(path.join(drawableDir, 'splash.xml'), splashLayerXml, 'utf8');

  const valuesDir = path.join(resDir, 'values');
  fs.mkdirSync(valuesDir, { recursive: true });
  const stylesPath = path.join(valuesDir, 'styles.xml');
  const stylesXmlContent = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme" parent="Theme.AppCompat.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:windowActionBar">false</item>
        <item name="android:windowNoTitle">true</item>
        <item name="android:windowFullscreen">true</item>
        <item name="android:windowContentOverlay">@null</item>
        <item name="android:windowBackground">#050608</item>
        <item name="android:colorBackground">#050608</item>
        <item name="android:windowShowWallpaper">false</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:windowActionBar">false</item>
        <item name="android:windowNoTitle">true</item>
        <item name="android:windowFullscreen">true</item>
        <item name="android:windowContentOverlay">@null</item>
        <item name="android:windowBackground">#050608</item>
        <item name="android:colorBackground">#050608</item>
        <item name="android:windowShowWallpaper">false</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.AppCompat.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:windowActionBar">false</item>
        <item name="android:windowNoTitle">true</item>
        <item name="android:windowFullscreen">true</item>
        <item name="android:windowContentOverlay">@null</item>
        <item name="android:windowBackground">@drawable/splash</item>
        <item name="android:colorBackground">#050608</item>
        <item name="android:windowShowWallpaper">false</item>
        <item name="android:statusBarColor">@android:color/transparent</item>
        <item name="android:navigationBarColor">@android:color/transparent</item>
    </style>
</resources>
`;
  fs.writeFileSync(stylesPath, stylesXmlContent, 'utf8');
  console.log('Configured NoActionBar fullscreen #050608 Android TV app themes.');
}

