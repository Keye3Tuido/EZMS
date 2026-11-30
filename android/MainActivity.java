package site.keye3tuido.ezms;

import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.WebSettings;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final String HOME_URL = "https://ezms.keye3tuido.site/?direct";
    private static final String SITE_HOST = "ezms.keye3tuido.site";
    private static final long CHECK_INTERVAL_MS = 5 * 60 * 1000L;
    private static final ExecutorService CACHE_WORKER = Executors.newSingleThreadExecutor();
    private static SiteCache cache;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Runnable checkForUpdates = new Runnable() {
        @Override
        public void run() {
            if (isOnline()) refreshCache();
            ui.postDelayed(this, CHECK_INTERVAL_MS);
        }
    };
    private ConnectivityManager connectivity;
    private ConnectivityManager.NetworkCallback networkCallback;
    private boolean checking;
    private boolean readingCache;
    private volatile SiteCache.Snapshot displayed;
    private String pageRelease;
    private String loadingLiveUrl;
    private int pageGeneration;
    private WebView webView;
    private View updateNotice;
    private View errorView;
    private String failedUrl;
    private TextView statusTitle;
    private TextView statusMessage;
    private Button retryButton;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (cache == null) cache = new SiteCache(URI.create(HOME_URL), getFilesDir().toPath().resolve("site.zip"));
        connectivity = getSystemService(ConnectivityManager.class);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);

        webView = new WebView(this);
        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);
        webView.getSettings().setAllowFileAccess(false);
        webView.getSettings().setAllowContentAccess(false);
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                SiteCache.Snapshot snapshot = displayed;
                if (snapshot == null || !"GET".equals(request.getMethod()) || !isSiteUrl(request.getUrl())) return null;
                try {
                    String key = SiteCache.key(URI.create(request.getUrl().toString()));
                    SiteCache.Asset asset = snapshot.get(key);
                    if (asset == null) return null;
                    String type = SiteCache.type(key);
                    if (type == null) return null;
                    String encoding = type.startsWith("image/") ? null : "UTF-8";
                    return new WebResourceResponse(type, encoding, 200, "OK",
                        java.util.Collections.singletonMap("Cache-Control", "no-store"),
                        new ByteArrayInputStream(asset.bytes));
                } catch (IllegalArgumentException e) {
                    return null;
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!request.isForMainFrame() || isSiteUrl(uri)) return false;
                if (request.hasGesture() && "https".equalsIgnoreCase(uri.getScheme())) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (ActivityNotFoundException e) {
                        Toast.makeText(MainActivity.this, "找不到可以打开链接的应用。", Toast.LENGTH_SHORT).show();
                    }
                }
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                pageGeneration++;
                if (displayed == null) {
                    pageRelease = null;
                    loadingLiveUrl = isSiteUrl(Uri.parse(url)) ? url : null;
                }
                showUpdateIfReady();
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (url.equals(loadingLiveUrl)) loadingLiveUrl = null;
                if (displayed != null || failedUrl != null || !isSiteUrl(Uri.parse(url))) return;
                int generation = pageGeneration;
                view.evaluateJavascript("(function(){const tag=document.querySelector('meta[name=ezms-release]');"
                    + "return tag ? tag.content : '';})()", value -> {
                        if (isDestroyed() || generation != pageGeneration || displayed != null
                            || failedUrl != null || !url.equals(view.getUrl()) || value == null) return;
                        // WebView returns a JSON string. Empty identifies a page from before release manifests.
                        if (value.equals("\"\"")) pageRelease = "";
                        else if (value.length() == 66 && value.startsWith("\"") && value.endsWith("\"")) {
                            String releaseId = value.substring(1, 65);
                            if (SiteCache.isReleaseId(releaseId)) pageRelease = releaseId;
                        }
                        showUpdateIfReady();
                    });
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                handleLoadError(request);
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                handleLoadError(request);
            }
        });
        webView.setDownloadListener((url, userAgent, disposition, mimeType, length) -> downloadApk(Uri.parse(url)));
        root.addView(webView, new FrameLayout.LayoutParams(-1, -1));
        errorView = createErrorView();
        root.addView(errorView, new FrameLayout.LayoutParams(-1, -1));
        updateNotice = createUpdateNotice();
        FrameLayout.LayoutParams noticeLayout = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.LEFT);
        noticeLayout.leftMargin = dp(12);
        noticeLayout.bottomMargin = dp(12);
        root.addView(updateNotice, noticeLayout);
        setContentView(root);
        configureInsets(root);

        openPage(HOME_URL);
    }

    private void openPage(String url) {
        if (cache.isLoaded()) {
            openAvailablePage(url);
            return;
        }
        readingCache = true;
        CACHE_WORKER.execute(() -> {
            try {
                cache.read();
            } catch (IOException e) {
                Log.w("EZMS", "Unable to read saved site", e);
            }
            ui.post(() -> {
                readingCache = false;
                if (isDestroyed()) return;
                openAvailablePage(url);
            });
        });
    }

    private void openAvailablePage(String url) {
        if (cache.current() == null && !isOnline()) {
            showError(Uri.parse(url));
            return;
        }
        loadPage(url, cache.current());
        if (isOnline()) refreshCache();
    }

    private void loadPage(String url, SiteCache.Snapshot version) {
        loadingLiveUrl = null;
        displayed = version;
        pageGeneration++;
        pageRelease = version == null ? null : java.util.Objects.toString(version.releaseId, "");
        updateNotice.setVisibility(View.GONE);
        hideError();
        webView.loadUrl(url);
    }

    private boolean isOnline() {
        Network network = connectivity.getActiveNetwork();
        NetworkCapabilities capabilities = network == null ? null : connectivity.getNetworkCapabilities(network);
        return capabilities != null && capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    private void refreshCache() {
        if (checking || isDestroyed()) return;
        checking = true;
        CACHE_WORKER.execute(() -> {
            try {
                cache.refresh();
            } catch (IOException e) {
                Log.d("EZMS", "Site refresh unavailable", e);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
            ui.post(() -> {
                checking = false;
                if (isDestroyed()) return;
                if (!restoreFailedPage()) showUpdateIfReady();
            });
        });
    }

    private void handleLoadError(WebResourceRequest request) {
        Uri url = request.getUrl();
        if (request.isForMainFrame()) {
            showError(url);
            return;
        }
        if (loadingLiveUrl == null || failedUrl != null || !isSiteUrl(url)) return;
        String path = url.getPath();
        if (path == null || !"application/javascript".equals(SiteCache.type(path))) return;

        // A loaded HTML document can still be unusable if a startup script failed.
        showError(Uri.parse(loadingLiveUrl));
        if (!restoreFailedPage() && isOnline()) refreshCache();
    }

    private boolean restoreFailedPage() {
        SiteCache.Snapshot saved = cache.current();
        if (failedUrl == null || saved == null || saved.get(SiteCache.key(URI.create(failedUrl))) == null) return false;
        loadPage(failedUrl, saved);
        return true;
    }

    private void showUpdateIfReady() {
        SiteCache.Snapshot saved = cache.current();
        boolean ready = failedUrl == null && pageRelease != null && saved != null && saved.releaseId != null
            && !saved.releaseId.equals(pageRelease);
        updateNotice.setVisibility(ready ? View.VISIBLE : View.GONE);
    }

    @Override
    protected void onStart() {
        super.onStart();
        networkCallback = new ConnectivityManager.NetworkCallback() {
            private Network validated;

            @Override
            public void onCapabilitiesChanged(Network network, NetworkCapabilities capabilities) {
                if (capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) {
                    if (network.equals(validated)) return;
                    validated = network;
                    ui.post(() -> {
                        if (networkCallback != this || readingCache) return;
                        if (failedUrl != null && cache.current() == null) openPage(failedUrl);
                        else refreshCache();
                    });
                } else if (network.equals(validated)) {
                    validated = null;
                }
            }

            @Override
            public void onLost(Network network) {
                if (network.equals(validated)) validated = null;
            }
        };
        connectivity.registerDefaultNetworkCallback(networkCallback);
        ui.postDelayed(checkForUpdates, CHECK_INTERVAL_MS);
    }

    @Override
    protected void onStop() {
        ui.removeCallbacks(checkForUpdates);
        connectivity.unregisterNetworkCallback(networkCallback);
        networkCallback = null;
        super.onStop();
    }

    private void configureInsets(View root) {
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(Color.WHITE);
            getWindow().setNavigationBarColor(Color.WHITE);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                WindowInsetsController controller = view.getWindowInsetsController();
                int lightBars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                if (controller != null) controller.setSystemBarsAppearance(lightBars, lightBars);
                Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        } else {
            root.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
    }

    private static boolean isSiteUrl(Uri uri) {
        return "https".equalsIgnoreCase(uri.getScheme()) && SITE_HOST.equalsIgnoreCase(uri.getHost())
            && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    private void downloadApk(Uri uri) {
        if (!isSiteUrl(uri) || !"/ezms.apk".equals(uri.getPath())) return;
        DownloadManager.Request request = new DownloadManager.Request(uri)
            .setTitle("无猜扫雷 EZMS")
            .setMimeType("application/vnd.android.package-archive")
            .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "ezms-" + System.currentTimeMillis() + ".apk")
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        try {
            getSystemService(DownloadManager.class).enqueue(request);
            Toast.makeText(this, "正在下载安卓版 APK。", Toast.LENGTH_SHORT).show();
        } catch (IllegalStateException | SecurityException e) {
            Toast.makeText(this, "无法开始下载，请检查系统下载服务。", Toast.LENGTH_SHORT).show();
        }
    }

    private View createUpdateNotice() {
        LinearLayout notice = new LinearLayout(this);
        notice.setGravity(Gravity.CENTER_VERTICAL);
        notice.setPadding(dp(14), 0, dp(4), 0);
        notice.setBackground(roundedBackground(Color.rgb(239, 246, 255), 12));
        notice.setElevation(dp(4));
        notice.setVisibility(View.GONE);
        notice.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);

        TextView label = new TextView(this);
        label.setText("新版已下载");
        label.setTextColor(Color.rgb(17, 24, 39));
        label.setTextSize(14);
        label.setTypeface(null, Typeface.BOLD);
        notice.addView(label);

        Button refresh = new Button(this, null, android.R.attr.borderlessButtonStyle);
        refresh.setText("刷新");
        refresh.setTextColor(Color.rgb(29, 78, 216));
        refresh.setTextSize(16);
        refresh.setTypeface(null, Typeface.BOLD);
        refresh.setMinWidth(dp(56));
        refresh.setMinHeight(dp(48));
        refresh.setOnClickListener(v -> {
            String url = webView.getUrl();
            String currentUrl = url != null && isSiteUrl(Uri.parse(url)) ? url : HOME_URL;
            loadPage(currentUrl, cache.current());
        });
        notice.addView(refresh);
        return notice;
    }

    private GradientDrawable roundedBackground(int color, int radius) {
        GradientDrawable background = new GradientDrawable();
        background.setColor(color);
        background.setCornerRadius(dp(radius));
        return background;
    }

    private View createErrorView() {
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(Color.WHITE);
        scroll.setVisibility(View.GONE);

        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setPadding(dp(24), dp(24), dp(24), dp(24));
        scroll.addView(panel, new ScrollView.LayoutParams(-1, -2));

        statusTitle = new TextView(this);
        statusTitle.setGravity(Gravity.CENTER);
        statusTitle.setAccessibilityHeading(true);
        statusTitle.setTextColor(Color.rgb(17, 24, 39));
        statusTitle.setTextSize(32);
        statusTitle.setTypeface(null, Typeface.BOLD);
        panel.addView(statusTitle);

        statusMessage = new TextView(this);
        statusMessage.setGravity(Gravity.CENTER);
        statusMessage.setMaxWidth(dp(360));
        statusMessage.setTextColor(Color.rgb(55, 65, 81));
        statusMessage.setTextSize(18);
        LinearLayout.LayoutParams messageLayout = new LinearLayout.LayoutParams(-2, -2);
        messageLayout.topMargin = dp(10);
        panel.addView(statusMessage, messageLayout);

        retryButton = new Button(this);
        retryButton.setText("重试");
        retryButton.setTextSize(20);
        retryButton.setTypeface(null, Typeface.BOLD);
        retryButton.setTextColor(Color.WHITE);
        retryButton.setMinHeight(dp(56));
        retryButton.setPadding(dp(24), dp(12), dp(24), dp(12));
        GradientDrawable buttonShape = roundedBackground(Color.rgb(29, 78, 216), 12);
        retryButton.setBackground(new RippleDrawable(ColorStateList.valueOf(0x33ffffff), buttonShape, null));
        retryButton.setOnClickListener(v -> openPage(failedUrl));
        LinearLayout.LayoutParams buttonLayout = new LinearLayout.LayoutParams(dp(192), -2);
        buttonLayout.topMargin = dp(24);
        panel.addView(retryButton, buttonLayout);
        return scroll;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void showError(Uri uri) {
        failedUrl = isSiteUrl(uri) ? uri.toString() : HOME_URL;
        boolean firstOffline = !isOnline() && displayed == null;
        statusTitle.setText(firstOffline ? "未联网" : "暂时无法加载 EZMS");
        statusMessage.setText(firstOffline ? "首次使用请连接网络后重试。" : "请检查网络连接后重试。");
        statusMessage.setVisibility(View.VISIBLE);
        updateNotice.setVisibility(View.GONE);
        webView.setVisibility(View.INVISIBLE);
        errorView.setVisibility(View.VISIBLE);
    }

    private void hideError() {
        failedUrl = null;
        errorView.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
    }

    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) {
            hideError();
            webView.goBack();
        } else {
            finish();
        }
    }

    @Override
    protected void onDestroy() {
        ui.removeCallbacksAndMessages(null);
        webView.destroy();
        super.onDestroy();
    }
}
