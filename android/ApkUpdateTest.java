package site.keye3tuido.ezms;

import com.sun.net.httpserver.HttpServer;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

final class ApkUpdateTest {
    public static void main(String[] args) throws Exception {
        AtomicReference<String> versionFile = new AtomicReference<>("2\n");
        AtomicInteger otherRequests = new AtomicInteger();
        AtomicInteger deployedVersion = new AtomicInteger(2);
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            try (exchange) {
                if (!exchange.getRequestURI().getPath().equals("/ezms-apk-version.txt")) {
                    otherRequests.incrementAndGet();
                    int deployed = deployedVersion.get();
                    String path = exchange.getRequestURI().getPath();
                    byte[] apk = path.equals("/ezms.apk") || path.equals("/ezms-" + deployed + ".apk")
                        ? new byte[] {(byte) (path.equals("/ezms.apk") && deployed == 2 ? 1 : deployed)}
                        : null;
                    if (apk == null) {
                        exchange.sendResponseHeaders(404, -1);
                        return;
                    }
                    exchange.sendResponseHeaders(200, apk.length);
                    exchange.getResponseBody().write(apk);
                    return;
                }
                byte[] bytes = versionFile.get().getBytes(StandardCharsets.US_ASCII);
                exchange.sendResponseHeaders(200, bytes.length);
                exchange.getResponseBody().write(bytes);
            }
        });
        server.start();
        try {
            URI home = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/?direct");
            long version = ApkUpdate.readVersion(home);
            expect(2, version, "published version");
            expect(0, otherRequests.get(), "version check must not access the APK");
            try (var apk = ApkUpdate.downloadUri(home, version).toURL().openStream()) {
                expect(2, apk.read(), "manual download must match the announced version even when the alias is stale");
            }
            expect(1, otherRequests.get(), "one request for the announced APK");

            deployedVersion.set(3);
            expect(2, ApkUpdate.readVersion(home), "marker can still report the preceding release");
            URI retired = ApkUpdate.downloadUri(home, version);
            HttpURLConnection request = (HttpURLConnection) retired.toURL().openConnection();
            URI retry;
            try {
                int status = request.getResponseCode();
                expect(404, status, "retired APK URL");
                retry = ApkUpdate.fallbackUri(retired, status);
            } finally {
                request.disconnect();
            }
            if (retry == null) throw new AssertionError("retired APK must fall back to the current download URL");
            expect(2, ApkUpdate.fallbackMinimumVersion(retry), "retry keeps the original version floor");
            URI newerRetry = ApkUpdate.fallbackUri(ApkUpdate.downloadUri(home, 3), 404);
            expect(3, ApkUpdate.fallbackMinimumVersion(newerRetry), "a newer marker sets a higher version floor");
            expect(0, ApkUpdate.fallbackMinimumVersion(home.resolve("/ezms.apk")), "plain download has no retry metadata");
            try (var apk = retry.toURL().openStream()) {
                expect(3, apk.read(), "forward deployment must download the current APK");
            }
            expect(3, otherRequests.get(), "one attempt at the retired URL and one retry");
            if (ApkUpdate.fallbackUri(retry, 404) != null || ApkUpdate.fallbackUri(retired, 503) != null) {
                throw new AssertionError("retry only a missing numbered APK, once");
            }

            versionFile.set("<html>Not found</html>");
            expect(0, ApkUpdate.readVersion(home), "invalid version file");
        } finally {
            server.stop(0);
        }
        System.out.println("ApkUpdate regression passed: version-only check, version-pinned download, retry across a forward deployment");
    }

    private static void expect(long expected, long actual, String scenario) {
        if (expected != actual) {
            throw new AssertionError(scenario + ": expected " + expected + ", got " + actual);
        }
    }
}
