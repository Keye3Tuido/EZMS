package site.keye3tuido.ezms;

import android.net.Uri;

// 站点地址与判断：只接受 HTTPS 的 EZMS 站点。
final class SiteUrls {
    static final String HOME_URL = "https://ezms.keye3tuido.site/?direct";
    static final String SITE_HOST = "ezms.keye3tuido.site";

    private SiteUrls() {}

    static boolean isSiteUrl(Uri uri) {
        return "https".equalsIgnoreCase(uri.getScheme()) && SITE_HOST.equalsIgnoreCase(uri.getHost())
            && (uri.getPort() == -1 || uri.getPort() == 443);
    }
}
