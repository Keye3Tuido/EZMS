package site.keye3tuido.ezms;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.database.Cursor;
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
import android.provider.MediaStore;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.ViewTreeObserver;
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
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.net.URI;
import java.nio.file.Files;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final String HOME_URL = "https://ezms.keye3tuido.site/?direct";
    private static final String SITE_HOST = "ezms.keye3tuido.site";
    private static final long CHECK_INTERVAL_MS = 60 * 60 * 1000L;
    private static final int REQUEST_DOWNLOAD_NOTIFICATIONS = 1;
    private static final String APK_DOWNLOAD_CHANNEL = "apk_downloads";
    private static final String APK_MIME_TYPE = "application/vnd.android.package-archive";
    private static final int NOTICE_ACTION_COLOR = 0xff285d96;
    private static final long NOTICE_FADE_MS = 180;
    private static final long NOTICE_MOVE_MS = 200;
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
    private Button retryButton;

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
        errorView = createErrorView();
        root.addView(errorView, new FrameLayout.LayoutParams(-1, -1));
        notices = new LinearLayout(this);
        notices.setOrientation(LinearLayout.VERTICAL);
        notices.setClipChildren(false);
        notices.setClipToPadding(false);
        pageNotice = createPageNotice();
        apkNotice = createApkNotice();
        FrameLayout.LayoutParams noticeLayout = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.LEFT);
        noticeLayout.leftMargin = dp(12);
        noticeLayout.rightMargin = dp(12);
        noticeLayout.bottomMargin = dp(12);
        root.addView(notices, noticeLayout);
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
        if (isOnline()) checkOnlineUpdates();
    }

    private void loadPage(String url, SiteCache.Snapshot version) {
        loadingLiveUrl = null;
        displayed = version;
        pageGeneration++;
        pageRelease = version == null ? null : java.util.Objects.toString(version.releaseId, "");
        setNoticeVisible(pageNotice, false);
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
                setNoticeVisible(apkNotice, publishedApkVersion > Math.max(installed, acknowledgedApkVersion));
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
        setNoticeVisible(pageNotice, pendingPageUpdate() != null);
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
            getSystemService(DownloadManager.class).enqueue(apkDownloadRequest(uri)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "ezms-" + System.currentTimeMillis() + ".apk")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED));
            Toast.makeText(this, "正在下载安卓版 APK。", Toast.LENGTH_SHORT).show();
        } catch (IllegalStateException | SecurityException e) {
            Toast.makeText(this, "无法开始下载，请检查系统下载服务。", Toast.LENGTH_SHORT).show();
        }
    }

    private static DownloadManager.Request apkDownloadRequest(Uri uri) {
        return new DownloadManager.Request(uri)
            .setTitle("无猜扫雷 EZMS")
            .setMimeType(APK_MIME_TYPE);
    }

    public static final class ApkDownloadReceiver extends BroadcastReceiver {
        private static final ExecutorService VERIFY_WORKER = Executors.newSingleThreadExecutor();

        @Override
        public void onReceive(Context context, Intent intent) {
            if (!DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())) return;
            long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
            if (id == -1) return;
            Context app = context.getApplicationContext();
            PendingResult pending = goAsync();
            VERIFY_WORKER.execute(() -> {
                try {
                    handleDownload(app, id);
                } finally {
                    pending.finish();
                }
            });
        }

        private static void handleDownload(Context context, long id) {
            DownloadManager downloads = context.getSystemService(DownloadManager.class);
            try (Cursor result = downloads.query(new DownloadManager.Query().setFilterById(id))) {
                if (result == null || !result.moveToFirst()) return;
                String url = result.getString(result.getColumnIndexOrThrow(DownloadManager.COLUMN_URI));
                if (url == null || !isSiteUrl(Uri.parse(url))) return;
                URI requested = URI.create(url);
                int status = result.getInt(result.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                long minimumVersion = ApkUpdate.fallbackMinimumVersion(requested);
                if (minimumVersion > 0) {
                    String localUrl = result.getString(result.getColumnIndexOrThrow(DownloadManager.COLUMN_LOCAL_URI));
                    finishFallback(context, downloads, id, status, localUrl, minimumVersion);
                } else if (status == DownloadManager.STATUS_FAILED) {
                    int reason = result.getInt(result.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
                    URI fallback = ApkUpdate.fallbackUri(requested, reason);
                    if (fallback == null) return;
                    // Keep the retry out of public Downloads until its actual version is known.
                    downloads.enqueue(apkDownloadRequest(Uri.parse(fallback.toString()))
                        .addRequestHeader("Cache-Control", "no-cache")
                        .setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, "ezms-retry-" + id + ".apk")
                        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE));
                    downloads.remove(id);
                }
            } catch (IllegalStateException | SecurityException e) {
                Log.w("EZMS", "Unable to handle APK download", e);
            }
        }

        private static void finishFallback(Context context, DownloadManager downloads, long id, int status,
                                           String localUrl, long minimumVersion) {
            if (status != DownloadManager.STATUS_SUCCESSFUL && status != DownloadManager.STATUS_FAILED) return;
            String message = "APK 下载失败，请稍后重试。";
            boolean saved = false;
            try {
                if (status == DownloadManager.STATUS_SUCCESSFUL && localUrl != null) {
                    Uri local = Uri.parse(localUrl);
                    File staging = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (!"file".equals(local.getScheme()) || local.getPath() == null || staging == null) {
                        throw new IOException("Missing staged APK path");
                    }
                    File archive = new File(local.getPath()).getCanonicalFile();
                    if (!staging.getCanonicalFile().equals(archive.getParentFile())) {
                        throw new IOException("APK is outside the staging directory");
                    }
                    PackageManager packages = context.getPackageManager();
                    PackageInfo apk = packages.getPackageArchiveInfo(archive.getPath(), 0);
                    long installed = packages.getPackageInfo(context.getPackageName(), 0).getLongVersionCode();
                    if (apk != null && context.getPackageName().equals(apk.packageName)) {
                        if (apk.getLongVersionCode() >= Math.max(minimumVersion, installed)) {
                            saveVerifiedApk(context.getContentResolver(), archive, apk.getLongVersionCode());
                            saved = true;
                            message = "APK 已保存到下载目录。";
                        } else {
                            message = "新版 APK 暂未就绪，请稍后重试。";
                        }
                    }
                }
            } catch (IOException | PackageManager.NameNotFoundException | IllegalStateException | SecurityException e) {
                Log.w("EZMS", "Unable to verify or save APK", e);
            } finally {
                downloads.remove(id);
            }
            if (saved && notifyApkDownloadComplete(context, id)) return;
            String result = message;
            new Handler(Looper.getMainLooper()).post(() -> Toast.makeText(context, result, Toast.LENGTH_SHORT).show());
        }

        private static boolean notifyApkDownloadComplete(Context context, long id) {
            NotificationManager notifications = context.getSystemService(NotificationManager.class);
            if (!notifications.areNotificationsEnabled()) return false;
            try {
                notifications.createNotificationChannel(new NotificationChannel(
                    APK_DOWNLOAD_CHANNEL, "APK 下载", NotificationManager.IMPORTANCE_LOW));
                if (notifications.getNotificationChannel(APK_DOWNLOAD_CHANNEL).getImportance()
                        == NotificationManager.IMPORTANCE_NONE) return false;
                PendingIntent openDownloads = PendingIntent.getActivity(context, 0,
                    new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS), PendingIntent.FLAG_IMMUTABLE);
                Notification notification = new Notification.Builder(context, APK_DOWNLOAD_CHANNEL)
                    .setSmallIcon(android.R.drawable.stat_sys_download_done)
                    .setContentTitle("EZMS APK 下载完成")
                    .setContentText("新版 APK 已保存到下载目录。")
                    .setContentIntent(openDownloads)
                    .setAutoCancel(true)
                    .build();
                notifications.notify("apk-download-" + id, 0, notification);
                return true;
            } catch (SecurityException e) {
                Log.d("EZMS", "Unable to show APK download notification", e);
                return false;
            }
        }

        private static void saveVerifiedApk(ContentResolver resolver, File archive, long version) throws IOException {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, "ezms-" + version + ".apk");
            values.put(MediaStore.Downloads.MIME_TYPE, APK_MIME_TYPE);
            values.put(MediaStore.Downloads.IS_PENDING, 1);
            Uri file = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (file == null) throw new IOException("Unable to create public download");
            boolean published = false;
            try {
                try (OutputStream out = resolver.openOutputStream(file)) {
                    if (out == null) throw new IOException("Unable to open public download");
                    Files.copy(archive.toPath(), out);
                }
                values.clear();
                values.put(MediaStore.Downloads.IS_PENDING, 0);
                if (resolver.update(file, values, null, null) != 1) {
                    throw new IOException("Unable to publish verified APK");
                }
                published = true;
            } finally {
                if (!published) resolver.delete(file, null, null);
            }
        }
    }

    private void setNoticeVisible(View notice, boolean visible) {
        if (visible == (notice.getParent() == notices)) return;
        if (!visible) {
            View remaining = notice == pageNotice ? apkNotice : pageNotice;
            if (remaining.getParent() == notices && remaining.isLaidOut()) animateNoticeReflow(remaining);
            notice.animate().cancel();
            notices.removeView(notice);
            notice.setTranslationY(0f);
            return;
        }

        LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(-2, -2);
        layout.topMargin = dp(8);
        // The bottom edge is anchored, so inserting above the existing cards preserves their position.
        notice.setAlpha(0f);
        notices.addView(notice, 0, layout);
        notice.animate().alpha(1f).setDuration(NOTICE_FADE_MS).start();
    }

    private void animateNoticeReflow(View notice) {
        // The bottom-anchored stack can move as a whole when it shrinks. Compare window positions.
        int[] before = new int[2];
        notice.getLocationInWindow(before);
        notices.getViewTreeObserver().addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener() {
            @Override
            public boolean onPreDraw() {
                notices.getViewTreeObserver().removeOnPreDrawListener(this);
                if (notice.getParent() != notices) return true;
                int[] after = new int[2];
                notice.getLocationInWindow(after);
                if (after[1] != before[1]) {
                    notice.setTranslationY(notice.getTranslationY() + before[1] - after[1]);
                    notice.animate().translationY(0f).setDuration(NOTICE_MOVE_MS).start();
                }
                return true;
            }
        });
    }

    private View createPageNotice() {
        LinearLayout notice = createUpdateNotice("新版页面已更新");
        LinearLayout buttons = addNoticeButtons(notice);
        buttons.addView(createNoticeButton("刷新", NOTICE_ACTION_COLOR, v -> new AlertDialog.Builder(this)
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
        buttons.addView(createNoticeButton("取消", 0xff52647a, v -> {
            SiteCache.Snapshot saved = pendingPageUpdate();
            if (saved != null) dismissedPageRelease = saved.releaseId;
            setNoticeVisible(pageNotice, false);
        }));
        return notice;
    }

    private View createApkNotice() {
        LinearLayout notice = createUpdateNotice("有新版 APK 可下载，请到页面底部下载并安装更新。");
        addNoticeButtons(notice).addView(createNoticeButton("确认", NOTICE_ACTION_COLOR, v -> {
            acknowledgedApkVersion = publishedApkVersion;
            setNoticeVisible(apkNotice, false);
        }));
        return notice;
    }

    private LinearLayout createUpdateNotice(String message) {
        LinearLayout notice = new LinearLayout(this);
        notice.setOrientation(LinearLayout.VERTICAL);
        notice.setPadding(dp(14), dp(10), dp(6), 0);
        GradientDrawable background = roundedBackground(Color.WHITE, 12);
        background.setStroke(dp(1), 0xffc6dbef);
        notice.setBackground(background);
        notice.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);

        TextView label = new TextView(this);
        label.setText(message);
        label.setTextColor(0xff172b44);
        label.setTextSize(14);
        label.setTypeface(null, Typeface.BOLD);
        label.setMaxWidth(dp(232));
        notice.addView(label);
        return notice;
    }

    private LinearLayout addNoticeButtons(LinearLayout notice) {
        LinearLayout buttons = new LinearLayout(this);
        buttons.setGravity(Gravity.END);
        notice.addView(buttons, new LinearLayout.LayoutParams(-1, -2));
        return buttons;
    }

    private Button createNoticeButton(String label, int color, View.OnClickListener onClick) {
        Button button = new Button(this, null, android.R.attr.borderlessButtonStyle);
        button.setText(label);
        button.setTextColor(color);
        button.setTextSize(16);
        button.setTypeface(null, Typeface.BOLD);
        button.setMinWidth(dp(56));
        button.setMinHeight(dp(48));
        button.setOnClickListener(onClick);
        return button;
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
        setNoticeVisible(pageNotice, false);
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
