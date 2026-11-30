package site.keye3tuido.ezms;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

final class SiteCacheTest {
    private static final String VERSION = "/ezms-site-version.txt";
    private static final String MANIFEST = "/ezms-release.txt";
    private static final String SCRIPT = "/app.js";

    public static void main(String[] args) throws Exception {
        Map<String, String> oldRelease = release("old", "old");
        Map<String, String> newRelease = release("new", "new");
        String first = oldRelease.get(VERSION).trim();
        String second = newRelease.get(VERSION).trim();
        AtomicReference<Map<String, String>> responses = new AtomicReference<>(oldRelease);
        AtomicBoolean truncateScript = new AtomicBoolean();
        ConcurrentLinkedQueue<String> requests = new ConcurrentLinkedQueue<>();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            try (exchange) {
                String path = exchange.getRequestURI().toString();
                requests.add(path);
                String content = responses.get().get(path);
                if (content == null) {
                    exchange.sendResponseHeaders(404, -1);
                    return;
                }
                byte[] data = content.getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(200, data.length);
                exchange.getResponseBody().write(data, 0,
                    truncateScript.get() && SCRIPT.equals(path) ? data.length - 1 : data.length);
            }
        });
        Path directory = Files.createTempDirectory("ezms-cache-test-");
        Path zip = directory.resolve("site.zip");
        Path incomplete = directory.resolve("incomplete.zip");
        server.start();
        try {
            URI home = URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/?direct");
            try (ZipOutputStream out = new ZipOutputStream(Files.newOutputStream(incomplete))) {
                out.setComment(first);
                for (String entry : List.of("guide.html", "index.html")) {
                    out.putNextEntry(new ZipEntry(entry));
                    out.write(oldRelease.get(entry.equals("index.html") ? "/?direct" : "/guide.html")
                        .getBytes(StandardCharsets.UTF_8));
                }
            }
            SiteCache broken = new SiteCache(home, incomplete);
            broken.read();
            require(broken.current() == null, "Incomplete same-version archive was accepted offline");
            broken.refresh();
            require("old".equals(text(broken.current(), SCRIPT)), "Same-version cache was not repaired");

            SiteCache cache = new SiteCache(home, zip);
            cache.refresh();
            require(first.equals(cache.current().releaseId), "Initial release was not saved");
            byte[] originalArchive = Files.readAllBytes(zip);

            requests.clear();
            cache.refresh();
            require(List.copyOf(requests).equals(List.of(VERSION)), "Unchanged release requested " + requests);

            responses.set(Map.of(VERSION, second + "\n", MANIFEST, oldRelease.get(MANIFEST)));
            requests.clear();
            rejectRefresh(cache);
            require(List.copyOf(requests).equals(List.of(VERSION, MANIFEST)), "Mismatched release requested " + requests);
            require(first.equals(cache.current().releaseId), "Version/manifest mismatch replaced the cache");

            responses.set(release("new", "old"));
            rejectRefresh(cache);
            require(first.equals(cache.current().releaseId), "Mixed release replaced the in-memory cache");

            responses.set(newRelease);
            truncateScript.set(true);
            rejectRefresh(cache);
            require(first.equals(cache.current().releaseId), "Interrupted download replaced the in-memory cache");
            require(Arrays.equals(originalArchive, Files.readAllBytes(zip)), "Interrupted download replaced the archive");
            SiteCache reopened = new SiteCache(home, zip);
            reopened.read();
            require(first.equals(reopened.current().releaseId), "Interrupted download invalidated the offline archive");

            truncateScript.set(false);
            requests.clear();
            reopened.refresh();
            require(requests.size() == 5
                && requests.containsAll(List.of(VERSION, MANIFEST, "/?direct", "/guide.html", SCRIPT)),
                "Retry did not download exactly the changed assets: " + requests);
            require(second.equals(reopened.current().releaseId), "Complete retry was not accepted");
            SiteCache offline = new SiteCache(home, zip);
            offline.read();
            require(second.equals(offline.current().releaseId), "Offline archive has the wrong release ID");
            require("new".equals(text(offline.current(), SCRIPT + "?v=2")), "Offline archive did not contain the verified script");
            System.out.println("SiteCache regression passed: incomplete archive rejected, interrupted transfer retried, complete release reopened");
        } finally {
            server.stop(0);
            Files.deleteIfExists(incomplete);
            Files.deleteIfExists(zip);
            Files.delete(directory);
        }
    }

    private static void rejectRefresh(SiteCache cache) throws Exception {
        try {
            cache.refresh();
            throw new AssertionError("An incomplete release was accepted");
        } catch (IOException expected) {
            // A refresh with incomplete data must leave the previous release untouched.
        }
    }

    private static String text(SiteCache.Snapshot snapshot, String path) {
        return new String(snapshot.get(path).bytes, StandardCharsets.UTF_8);
    }

    private static Map<String, String> release(String expectedScript, String servedScript) throws Exception {
        Map<String, String> files = new LinkedHashMap<>();
        files.put(SCRIPT, expectedScript);
        files.put("/guide.html", "<head></head><h1>Guide</h1>");
        files.put("/index.html", "<head></head><script src=app.js></script>");
        files.put("/styles.css", "body{color:black}");
        StringBuilder sourceInventory = new StringBuilder();
        for (var entry : files.entrySet()) {
            sourceInventory.append(hash(entry.getValue())).append(' ').append(entry.getKey()).append('\n');
        }
        String id = hash(sourceInventory.toString());
        StringBuilder manifest = new StringBuilder(id).append('\n');
        Map<String, String> responses = new LinkedHashMap<>();
        for (var entry : files.entrySet()) {
            String path = entry.getKey();
            String body = entry.getValue().replace("<head>", "<head>\n    <meta name=\"ezms-release\" content=\"" + id + "\">");
            manifest.append(hash(body)).append(' ').append(path).append('\n');
            responses.put(path.equals("/index.html") ? "/?direct" : path, path.equals(SCRIPT) ? servedScript : body);
        }
        responses.put(VERSION, id + "\n");
        responses.put(MANIFEST, manifest.toString());
        return responses;
    }

    private static String hash(String text) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));
    }

    private static void require(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }
}
