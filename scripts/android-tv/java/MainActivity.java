package com.ambient.tvlauncher;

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
import android.os.SystemClock;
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
    private static final long DPAD_REPEAT_INTERVAL_MS = 135L;
    private static final long NATIVE_BOOT_WATCHDOG_MS = 3000L;

    private final Handler okHandler = new Handler(Looper.getMainLooper());
    private final Handler bootHandler = new Handler(Looper.getMainLooper());
    private boolean okLongPressTriggered = false;
    private boolean interceptingBridgeContentView = false;
    private volatile boolean reactReady = false;
    private volatile boolean jsFallbackActive = false;
    private volatile boolean jsTextInputPassthrough = false;
    private volatile boolean activityStopped = false;
    private volatile boolean rendererEvictedInBackground = false;
    private boolean bridgeInitFailed = false;
    private volatile String lastWebViewError = null;
    private volatile long nativeDpadSeq = 0L;
    private volatile long jsAckedDpadSeq = 0L;
    private long lastDpadHoldDispatchMs = 0L;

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

        @JavascriptInterface
        public void setTextInputPassthrough(boolean active) {
            jsTextInputPassthrough = active;
        }
    }

    private void onWebViewReadySignal(String source) {
        Log.i(LOG_TAG, "WebView ready signal received (" + source + ")");
        reactReady = true;
        jsFallbackActive = false;
        jsTextInputPassthrough = false;
        runOnUiThread(() -> {
            bootHandler.removeCallbacks(bootWatchdogRunnable);
            hideNativeHomeFallback();
            revealWebViewAndDismissSplash(true);
        });
    }

    private void showBootTimeoutSafeHome() {
        String appUrl = getBridge() != null ? getBridge().getAppUrl() : "https://localhost";
        String detail = "WebView did not fire a ready event within 3 seconds.\nSource: " + appUrl;
        if (lastWebViewError != null && !lastWebViewError.trim().isEmpty()) {
            detail += "\nDetails: " + lastWebViewError.trim();
        }
        Log.e(LOG_TAG, "3s boot watchdog triggered Safe Home: " + detail.replace("\n", " | "));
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
        jsTextInputPassthrough = false;
        lastDpadHoldDispatchMs = 0L;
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
                jsTextInputPassthrough = false;
                lastDpadHoldDispatchMs = 0L;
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
        lastDpadHoldDispatchMs = 0L;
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
        final String dpadDir = mapDpadDirection(event.getKeyCode());
        if (dpadDir != null && reactReady && !jsFallbackActive && !jsTextInputPassthrough && wv != null) {
            int action = event.getAction();
            if (action == KeyEvent.ACTION_DOWN) {
                boolean isRepeat = event.getRepeatCount() > 0;
                long nowMs = SystemClock.uptimeMillis();
                if (!isRepeat) {
                    lastDpadHoldDispatchMs = nowMs;
                } else if (nowMs - lastDpadHoldDispatchMs < DPAD_REPEAT_INTERVAL_MS) {
                    return true;
                } else {
                    lastDpadHoldDispatchMs = nowMs;
                }
                final long seq = ++nativeDpadSeq;
                final String js = "window.dispatchEvent(new CustomEvent('tv-hardware-dpad',{detail:{dir:'"
                    + dpadDir
                    + "',repeat:"
                    + (isRepeat ? "true" : "false")
                    + ",seq:"
                    + seq
                    + "}}));";
                wv.evaluateJavascript(js, null);
                return true;
            }
            if (action == KeyEvent.ACTION_UP) {
                lastDpadHoldDispatchMs = 0L;
                return true;
            }
            return true;
        }

        boolean hadFocus = wv != null && wv.hasFocus();
        boolean handled = super.dispatchKeyEvent(event);
        if (!handled && wv != null && !hadFocus) {
            wv.requestFocus();
            handled = wv.dispatchKeyEvent(event);
        }
        return handled;
    }

    @Override
    public void onDestroy() {
        okHandler.removeCallbacks(okLongPressRunnable);
        bootHandler.removeCallbacks(bootWatchdogRunnable);
        super.onDestroy();
    }
}
