package site.keye3tuido.ezms;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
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
import android.webkit.WebSettings;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import static site.keye3tuido.ezms.SiteUrls.HOME_URL;
import static site.keye3tuido.ezms.SiteUrls.isSiteUrl;

public final class MainActivity extends Activity {
    private static final long CHECK_INTERVAL_MS = 60 * 60 * 1000L;
    private static final int REQUEST_DOWNLOAD_NOTIFICATIONS = 1;
    private static final int NOTICE_ACTION_COLOR = 0xff285d96;
    private static final ExecutorService CACHE_WORKER = Executors.newSingleThreadExecutor();
    private static final ExecutorService APK_WORKER = Executors.newSingleThreadExecutor();
    private static SiteCache cache;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final Runnable checkForUpdates = new Runnable() {
        @Override
        public void run() {
            if (isOnline()) checkOnlineUpdates();
            ui.postDelayed(this, CHECK_INTERVAL_MS);
        }
    };
    private ConnectivityManager connectivity;
    private ConnectivityManager.NetworkCallback networkCallback;
    private boolean checking;
    private boolean checkingApk;
    private boolean readingCache;
    private volatile SiteCache.Snapshot displayed;
    private String pageRelease;
    private String dismissedPageRelease;
    private long publishedApkVersion;
    private long acknowledgedApkVersion;
    private String loadingLiveUrl;
    private int pageGeneration;
    private WebView webView;
    private LinearLayout notices;
    private View pageNotice;
    private View apkNotice;
    private View errorView;
    private String failedUrl;
    private TextView statusTitle;
    private TextView statusMessage;
    private NoticeViews views;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (cache == null) cache = new SiteCache(URI.create(HOME_URL), getFilesDir().toPath().resolve("site.zip"));
        connectivity = getSystemService(ConnectivityManager.class);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        root.setClipChildren(false);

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
                if (!request.isForMainFrame()) return false;
                if (isSiteUrl(uri)) {
                    if (!"/ezms.apk".equals(uri.getPath())) return false;
                    if (request.hasGesture()) downloadApk(uri);
                    return true;
                }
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
                if (!isSiteUrl(Uri.parse(url))) return;
                // Let the navigation handler select a version before WebView fetches the download URL.
                view.evaluateJavascript("document.querySelector('a[href=\"ezms.apk\"][download]')"
                    + "?.removeAttribute('download')", null);
                if (displayed != null || failedUrl != null) return;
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
        views = new NoticeViews(this);
        NoticeViews.ErrorPanel error = views.createErrorView(v -> openPage(failedUrl));
        errorView = error.view;
        statusTitle = error.title;
        statusMessage = error.message;
        root.addView(errorView, new FrameLayout.LayoutParams(-1, -1));
        notices = new LinearLayout(this);
        notices.setOrientation(LinearLayout.VERTICAL);
        notices.setClipChildren(false);
        notices.setClipToPadding(false);
        pageNotice = createPageNotice();
        apkNotice = createApkNotice();
        FrameLayout.LayoutParams noticeLayout = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.LEFT);
        noticeLayout.leftMargin = views.dp(12);
        noticeLayout.rightMargin = views.dp(12);
        noticeLayout.bottomMargin = views.dp(12);
        root.addView(notices, noticeLayout);
        setContentView(root);
        SystemBars.configure(this, root);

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
        if (isOnline()) checkOnlineUpdates();
    }

    private void loadPage(String url, SiteCache.Snapshot version) {
        loadingLiveUrl = null;
        displayed = version;
        pageGeneration++;
        pageRelease = version == null ? null : java.util.Objects.toString(version.releaseId, "");
        views.setNoticeVisible(notices, pageNotice, false);
        hideError();
        webView.loadUrl(url);
    }

    private boolean isOnline() {
        Network network = connectivity.getActiveNetwork();
        NetworkCapabilities capabilities = network == null ? null : connectivity.getNetworkCapabilities(network);
        return capabilities != null && capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
    }

    private void checkOnlineUpdates() {
        refreshCache();
        if (checkingApk || isDestroyed()) return;
        checkingApk = true;
        APK_WORKER.execute(() -> {
            long installed;
            long published;
            try {
                installed = getPackageManager().getPackageInfo(getPackageName(), 0).getLongVersionCode();
                published = ApkUpdate.readVersion(URI.create(HOME_URL));
            } catch (IOException | PackageManager.NameNotFoundException e) {
                Log.d("EZMS", "APK update check unavailable", e);
                ui.post(() -> checkingApk = false);
                return;
            }
            ui.post(() -> {
                checkingApk = false;
                if (isDestroyed()) return;
                publishedApkVersion = Math.max(publishedApkVersion, published);
                views.setNoticeVisible(notices, apkNotice, publishedApkVersion > Math.max(installed, acknowledgedApkVersion));
            });
        });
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
        views.setNoticeVisible(notices, pageNotice, pendingPageUpdate() != null);
    }

    private SiteCache.Snapshot pendingPageUpdate() {
        SiteCache.Snapshot saved = cache.current();
        if (failedUrl != null || pageRelease == null || saved == null || saved.releaseId == null
            || saved.releaseId.equals(pageRelease) || saved.releaseId.equals(dismissedPageRelease)) return null;
        return saved;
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
                        else checkOnlineUpdates();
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

    private void downloadApk(Uri uri) {
        if (!isSiteUrl(uri) || !"/ezms.apk".equals(uri.getPath())) return;
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            SharedPreferences preferences = getPreferences(MODE_PRIVATE);
            if (!preferences.getBoolean("asked_download_notifications", false)) {
                preferences.edit().putBoolean("asked_download_notifications", true).apply();
                requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, REQUEST_DOWNLOAD_NOTIFICATIONS);
                return;
            }
        }
        startApkDownload();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQUEST_DOWNLOAD_NOTIFICATIONS) startApkDownload();
    }

    private void startApkDownload() {
        long knownVersion = publishedApkVersion;
        APK_WORKER.execute(() -> {
            URI home = URI.create(HOME_URL);
            long version = knownVersion;
            try {
                version = Math.max(version, ApkUpdate.readVersion(home));
            } catch (IOException e) {
                Log.d("EZMS", "Unable to refresh APK version before download", e);
            }
            long published = version;
            ui.post(() -> {
                if (isDestroyed()) return;
                publishedApkVersion = Math.max(publishedApkVersion, published);
                if (publishedApkVersion == 0) {
                    Toast.makeText(this, "暂时无法获取 APK 版本，请联网后重试。", Toast.LENGTH_SHORT).show();
                    return;
                }
                enqueueApkDownload(Uri.parse(ApkUpdate.downloadUri(home, publishedApkVersion).toString()));
            });
        });
    }

    private void enqueueApkDownload(Uri uri) {
        try {
            getSystemService(DownloadManager.class).enqueue(ApkDownloadReceiver.apkDownloadRequest(uri)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "ezms-" + System.currentTimeMillis() + ".apk")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED));
            Toast.makeText(this, "正在下载安卓版 APK。", Toast.LENGTH_SHORT).show();
        } catch (IllegalStateException | SecurityException e) {
            Toast.makeText(this, "无法开始下载，请检查系统下载服务。", Toast.LENGTH_SHORT).show();
        }
    }

    private View createPageNotice() {
        LinearLayout notice = views.createUpdateNotice("新版页面已更新");
        LinearLayout buttons = views.addNoticeButtons(notice);
        buttons.addView(views.createNoticeButton("刷新", NOTICE_ACTION_COLOR, v -> new AlertDialog.Builder(this)
            .setMessage("刷新会丢失当前页面的进度，是否确认？")
            .setNegativeButton("取消", null)
            .setPositiveButton("确认", (dialog, which) -> {
                SiteCache.Snapshot saved = pendingPageUpdate();
                if (saved == null) return;
                String url = webView.getUrl();
                String currentUrl = url != null && isSiteUrl(Uri.parse(url)) ? url : HOME_URL;
                loadPage(currentUrl, saved);
            })
            .show()));
        buttons.addView(views.createNoticeButton("取消", 0xff52647a, v -> {
            SiteCache.Snapshot saved = pendingPageUpdate();
            if (saved != null) dismissedPageRelease = saved.releaseId;
            views.setNoticeVisible(notices, pageNotice, false);
        }));
        return notice;
    }

    private View createApkNotice() {
        LinearLayout notice = views.createUpdateNotice("有新版 APK 可下载，请到页面底部下载并安装更新。");
        views.addNoticeButtons(notice).addView(views.createNoticeButton("确认", NOTICE_ACTION_COLOR, v -> {
            acknowledgedApkVersion = publishedApkVersion;
            views.setNoticeVisible(notices, apkNotice, false);
        }));
        return notice;
    }

    private void showError(Uri uri) {
        failedUrl = isSiteUrl(uri) ? uri.toString() : HOME_URL;
        boolean firstOffline = !isOnline() && displayed == null;
        statusTitle.setText(firstOffline ? "未联网" : "暂时无法加载 EZMS");
        statusMessage.setText(firstOffline ? "首次使用请连接网络后重试。" : "请检查网络连接后重试。");
        statusMessage.setVisibility(View.VISIBLE);
        views.setNoticeVisible(notices, pageNotice, false);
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
