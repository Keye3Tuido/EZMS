package site.keye3tuido.ezms;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class ApkUpdate {
    private static final Pattern NUMBERED_APK = Pattern.compile("/ezms-([1-9][0-9]{0,9})\\.apk");
    private static final Pattern FALLBACK_QUERY = Pattern.compile("retry=([0-9]+)&min=([1-9][0-9]{0,9})");

    static long readVersion(URI home) throws IOException {
        URI url = home.resolve("/ezms-apk-version.txt");
        HttpURLConnection connection = (HttpURLConnection) url.toURL().openConnection();
        connection.setConnectTimeout(4000);
        connection.setReadTimeout(5000);
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setRequestProperty("Cache-Control", "no-cache");
        try {
            if (connection.getResponseCode() != 200) return 0;
            try (InputStream in = connection.getInputStream()) {
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                for (int next; (next = in.read()) != -1;) {
                    if (bytes.size() == 12) return 0;
                    bytes.write(next);
                }
                String release = bytes.toString("US-ASCII").trim();
                if (!release.matches("[1-9][0-9]{0,9}")) return 0;
                return Long.parseLong(release);
            }
        } finally {
            connection.disconnect();
        }
    }

    static URI downloadUri(URI home, long version) {
        return home.resolve("/ezms-" + version + ".apk");
    }

    static URI fallbackUri(URI download, int status) {
        if (status != HttpURLConnection.HTTP_NOT_FOUND || download.getPath() == null) return null;
        Matcher numbered = NUMBERED_APK.matcher(download.getPath());
        if (!numbered.matches()) return null;
        // The version marker and APK files can switch at different times during deployment.
        return download.resolve("/ezms.apk?retry=" + System.currentTimeMillis() + "&min=" + numbered.group(1));
    }

    static long fallbackMinimumVersion(URI download) {
        if (!"/ezms.apk".equals(download.getPath()) || download.getRawQuery() == null) return 0;
        Matcher query = FALLBACK_QUERY.matcher(download.getRawQuery());
        return query.matches() ? Long.parseLong(query.group(2)) : 0;
    }
}
