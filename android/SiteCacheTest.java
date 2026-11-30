package site.keye3tuido.ezms;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

final class SiteCacheTest {
    private static final String FIRST = "1".repeat(64);
    private static final String SECOND = "2".repeat(64);
    private static final String SCRIPT = "/app.js";

    public static void main(String[] args) throws Exception {
        AtomicReference<Map<String, String>> responses = new AtomicReference<>(release(FIRST, "old", "old"));
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            try (exchange) {
                String path = exchange.getRequestURI().toString();
                String content = responses.get().get(path);
                if (content == null) {
                    exchange.sendResponseHeaders(404, -1);
                    return;
                }
                byte[] data = content.getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(200, data.length);
                exchange.getResponseBody().write(data);
            }
        });
        Path directory = Files.createTempDirectory("ezms-cache-test-");
        Path zip = directory.resolve("site.zip");
        server.start();
        try {
            URI home = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/?direct");
            SiteCache cache = new SiteCache(home, zip);
            cache.refresh();
            require(FIRST.equals(cache.current().releaseId), "Initial release was not saved");

            responses.set(release(SECOND, "new", "old"));
            try {
                cache.refresh();
                throw new AssertionError("Mixed release was accepted");
            } catch (IOException e) {
                require(e.getCause() != null && e.getCause().getMessage().contains("checksum mismatch"),
                    "Refresh did not reject the mismatched script");
            }
            require(FIRST.equals(cache.current().releaseId), "Mixed release replaced the in-memory cache");
            SiteCache reopened = new SiteCache(home, zip);
            reopened.read();
            require(FIRST.equals(reopened.current().releaseId), "Mixed release replaced the offline archive");

            responses.set(release(SECOND, "new", "new"));
            reopened.refresh();
            require(SECOND.equals(reopened.current().releaseId), "Complete newer release was not accepted");
            SiteCache offline = new SiteCache(home, zip);
            offline.read();
            require(SECOND.equals(offline.current().releaseId), "Offline archive has the wrong release ID");
            require("new".equals(new String(offline.current().get(SCRIPT + "?v=2").bytes, StandardCharsets.UTF_8)),
                "Offline archive did not serve the verified bytes for the versioned URL");
            System.out.println("SiteCache regression passed: mixed release rejected, complete release promoted and reopened");
        } finally {
            server.stop(0);
            Files.deleteIfExists(zip);
            Files.delete(directory);
        }
    }

    private static Map<String, String> release(String id, String expectedScript, String servedScript) throws Exception {
        String index = "<meta name=ezms-release content=" + id + ">";
        String guide = "<h1>Guide</h1>";
        String manifest = id + '\n' + hash(index) + " /index.html\n" + hash(guide) + " /guide.html\n"
            + hash(expectedScript) + " " + SCRIPT + '\n';
        return Map.of("/ezms-release.txt", manifest, "/?direct", index, "/guide.html", guide, SCRIPT, servedScript);
    }

    private static String hash(String text) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));
    }

    private static void require(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }
}
