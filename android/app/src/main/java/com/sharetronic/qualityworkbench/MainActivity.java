package com.sharetronic.qualityworkbench;

import android.app.Activity;
import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.PopupMenu;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import org.mozilla.geckoview.GeckoResult;
import org.mozilla.geckoview.GeckoRuntime;
import org.mozilla.geckoview.GeckoSession;
import org.mozilla.geckoview.GeckoView;
import org.mozilla.geckoview.WebExtension;

public final class MainActivity extends Activity {
    private static final String HOME = "https://qms.sharetronic.com/qms-pad-front/login";
    private static final String QMS_LOGIN = "https://qms.sharetronic.com/qms-pad-front/login";
    private static final String QMS_ENVIRONMENT = "https://qms.sharetronic.com/qms-front/iqc/iqcDocuments";
    private static final String EXTENSION_PATH = "resource://android/assets/qms/";
    private static final String EXTENSION_ID = "qms-workbench@sharetronic.com";
    private static final int NAVY = Color.rgb(32, 59, 74);
    private static final int BLUE = Color.rgb(49, 107, 255);
    private static final int INK = Color.rgb(32, 47, 59);
    private static final int MUTED = Color.rgb(111, 127, 140);
    private static GeckoRuntime geckoRuntime;
    private static final String PREFS = "qms-workbench";
    private static final String PREF_BACKGROUND_ENABLED = "background-enabled";
    private static final String PREF_NOTIFICATION_ASKED = "notification-permission-asked";

    private GeckoView browser;
    private GeckoSession session;
    private EditText address;
    private ProgressBar progress;
    private TextView backButton;
    private TextView forwardButton;
    private boolean canGoBack;
    private boolean canGoForward;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().setStatusBarColor(NAVY);
        getWindow().setNavigationBarColor(NAVY);
        buildBrowserUi();
        startGecko();
        if (getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean(PREF_BACKGROUND_ENABLED, true)) {
            startBackgroundKeepAlive();
        }
    }

    private void buildBrowserUi() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.rgb(242, 246, 249));

        LinearLayout chrome = new LinearLayout(this);
        chrome.setOrientation(LinearLayout.VERTICAL);
        chrome.setPadding(dp(8), dp(6), dp(8), dp(7));
        chrome.setBackgroundColor(NAVY);

        LinearLayout controls = new LinearLayout(this);
        controls.setGravity(Gravity.CENTER_VERTICAL);
        backButton = iconButton("‹", "后退");
        forwardButton = iconButton("›", "前进");
        TextView refresh = iconButton("↻", "刷新");
        TextView home = textButton("工作台");
        TextView more = iconButton("⋮", "更多");
        backButton.setOnClickListener(v -> { if (session != null && canGoBack) session.goBack(); });
        forwardButton.setOnClickListener(v -> { if (session != null && canGoForward) session.goForward(); });
        refresh.setOnClickListener(v -> { if (session != null) session.reload(); });
        home.setOnClickListener(v -> load(HOME));
        more.setOnClickListener(this::showMenu);
        controls.addView(backButton);
        controls.addView(forwardButton);
        controls.addView(refresh);
        controls.addView(home, new LinearLayout.LayoutParams(0, dp(42), 1f));
        controls.addView(more);

        LinearLayout addressRow = new LinearLayout(this);
        addressRow.setGravity(Gravity.CENTER_VERTICAL);
        addressRow.setPadding(dp(3), 0, dp(3), 0);
        addressRow.setBackground(roundRect(Color.rgb(249, 251, 252), dp(9)));
        address = new EditText(this);
        address.setSingleLine(true);
        address.setTextSize(14);
        address.setTextColor(INK);
        address.setHintTextColor(MUTED);
        address.setHint("输入 QMS 网址");
        address.setPadding(dp(10), 0, dp(6), 0);
        address.setBackgroundColor(Color.TRANSPARENT);
        address.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI);
        address.setImeOptions(EditorInfo.IME_ACTION_GO);
        address.setOnEditorActionListener((view, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_GO || (event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER)) {
                load(address.getText().toString());
                return true;
            }
            return false;
        });
        TextView go = textButton("打开");
        go.setTextColor(BLUE);
        go.setOnClickListener(v -> load(address.getText().toString()));
        addressRow.addView(address, new LinearLayout.LayoutParams(0, dp(42), 1f));
        addressRow.addView(go, new LinearLayout.LayoutParams(dp(54), dp(42)));

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setProgressTintList(android.content.res.ColorStateList.valueOf(BLUE));
        progress.setProgressBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.rgb(223, 230, 239)));
        progress.setVisibility(View.GONE);

        chrome.addView(controls, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(42)));
        LinearLayout.LayoutParams addressParams = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(42));
        addressParams.topMargin = dp(5);
        chrome.addView(addressRow, addressParams);
        root.addView(chrome, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        root.addView(progress, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(2)));

        browser = new GeckoView(this);
        root.addView(browser, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));
        setContentView(root);
    }

    private void startGecko() {
        try {
            if (geckoRuntime == null) geckoRuntime = GeckoRuntime.create(getApplicationContext());
            GeckoRuntime runtime = geckoRuntime;
            session = new GeckoSession();
            session.setNavigationDelegate(new GeckoSession.NavigationDelegate() {
                @Override
                public void onLocationChange(GeckoSession current, String url,
                        java.util.List<GeckoSession.PermissionDelegate.ContentPermission> permissions,
                        Boolean hasUserGesture) {
                    if (url != null) address.setText(url);
                }

                @Override
                public void onCanGoBack(GeckoSession current, boolean value) {
                    canGoBack = value;
                    updateNavigationButtons();
                }

                @Override
                public void onCanGoForward(GeckoSession current, boolean value) {
                    canGoForward = value;
                    updateNavigationButtons();
                }
            });
            session.setProgressDelegate(new GeckoSession.ProgressDelegate() {
                @Override
                public void onProgressChange(GeckoSession current, int value) {
                    progress.setProgress(value);
                    progress.setVisibility(value >= 100 ? View.GONE : View.VISIBLE);
                }
            });

            runtime.getWebExtensionController()
                    .ensureBuiltIn(EXTENSION_PATH, EXTENSION_ID)
                    .accept((WebExtension extension) -> {
                        session.open(runtime);
                        browser.setSession(session);
                        load(HOME);
                    }, error -> runOnUiThread(() -> Toast.makeText(this,
                            "自动化扩展加载失败：" + error.getMessage(), Toast.LENGTH_LONG).show()));
        } catch (RuntimeException error) {
            Toast.makeText(this, "浏览器内核启动失败：" + error.getMessage(), Toast.LENGTH_LONG).show();
        }
    }

    private void showMenu(View anchor) {
        PopupMenu menu = new PopupMenu(this, anchor);
        boolean backgroundEnabled = getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean(PREF_BACKGROUND_ENABLED, true);
        menu.getMenu().add(backgroundEnabled ? "关闭后台保持" : "开启后台保持")
                .setOnMenuItemClickListener(item -> {
                    setBackgroundKeepAlive(!backgroundEnabled);
                    return true;
                });
        menu.getMenu().add("QMS 登录与 IQC 自动过账").setOnMenuItemClickListener(item -> { load(QMS_LOGIN + "?qmsWorkbenchAuto=post"); return true; });
        menu.getMenu().add("环保检测自动过账").setOnMenuItemClickListener(item -> { load(QMS_ENVIRONMENT + "?qmsWorkbenchAuto=post"); return true; });
        menu.getMenu().add("泰国协创 T100 同步").setOnMenuItemClickListener(item -> { load(QMS_ENVIRONMENT + "?qmsWorkbenchAuto=sync"); return true; });
        menu.getMenu().add("QMS 登录页").setOnMenuItemClickListener(item -> { load(QMS_LOGIN); return true; });
        menu.show();
    }

    private void setBackgroundKeepAlive(boolean enabled) {
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean(PREF_BACKGROUND_ENABLED, enabled).apply();
        if (enabled) {
            startBackgroundKeepAlive();
            Toast.makeText(this, "后台保持已开启；系统通知栏可停止", Toast.LENGTH_SHORT).show();
        } else {
            stopService(new Intent(this, BackgroundAutomationService.class));
            Toast.makeText(this, "后台保持已关闭", Toast.LENGTH_SHORT).show();
        }
    }

    private void startBackgroundKeepAlive() {
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                && !getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean(PREF_NOTIFICATION_ASKED, false)) {
            getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean(PREF_NOTIFICATION_ASKED, true).apply();
            requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 7001);
        }
        Intent intent = new Intent(this, BackgroundAutomationService.class);
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(intent);
        else startService(intent);
    }

    private void load(String value) {
        if (session == null) return;
        String target = value == null ? "" : value.trim();
        if (target.isEmpty() || target.equals("QMS 工作台")) target = HOME;
        if (!target.contains("://") && !target.startsWith("about:")) target = "https://" + target;
        session.loadUri(target);
    }

    private TextView iconButton(String glyph, String description) {
        TextView button = new TextView(this);
        button.setText(glyph);
        button.setTextColor(Color.WHITE);
        button.setTextSize(24);
        button.setGravity(Gravity.CENTER);
        button.setContentDescription(description);
        button.setBackgroundResource(android.R.drawable.list_selector_background);
        button.setLayoutParams(new LinearLayout.LayoutParams(dp(42), dp(42)));
        return button;
    }

    private TextView textButton(String label) {
        TextView button = new TextView(this);
        button.setText(label);
        button.setTextColor(Color.WHITE);
        button.setTextSize(14);
        button.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        button.setGravity(Gravity.CENTER);
        button.setPadding(dp(4), 0, dp(4), 0);
        button.setBackgroundResource(android.R.drawable.list_selector_background);
        return button;
    }

    private GradientDrawable roundRect(int color, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(color);
        shape.setCornerRadius(radius);
        return shape;
    }

    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void updateNavigationButtons() {
        backButton.setAlpha(canGoBack ? 1f : 0.45f);
        forwardButton.setAlpha(canGoForward ? 1f : 0.45f);
    }

    @Override
    public void onBackPressed() {
        if (session != null && canGoBack) session.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (session != null) session.setActive(true);
    }

    @Override
    protected void onDestroy() {
        if (session != null) {
            browser.releaseSession();
            session.close();
            session = null;
        }
        super.onDestroy();
    }
}
