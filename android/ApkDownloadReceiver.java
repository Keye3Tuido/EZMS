package site.keye3tuido.ezms;

import android.app.DownloadManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Log;
import android.widget.Toast;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.net.URI;
import java.nio.file.Files;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

// APK 下载完成后的核验与保存：校验版本后写入公共下载目录，失败时改用备用地址重试。
public final class ApkDownloadReceiver extends BroadcastReceiver {
    static final String APK_DOWNLOAD_CHANNEL = "apk_downloads";
    static final String APK_MIME_TYPE = "application/vnd.android.package-archive";
    static DownloadManager.Request apkDownloadRequest(Uri uri) {
        return new DownloadManager.Request(uri)
            .setTitle("无猜扫雷 EZMS")
            .setMimeType(APK_MIME_TYPE);
    }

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
            if (url == null || !SiteUrls.isSiteUrl(Uri.parse(url))) return;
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
