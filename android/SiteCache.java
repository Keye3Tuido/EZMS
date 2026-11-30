package site.keye3tuido.ezms;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;

final class SiteCache {
    private static final String HOME = "/index.html";
    private static final String GUIDE = "/guide.html";
    private static final Pattern RELEASE_ID = Pattern.compile("[0-9a-f]{64}");
    private static final Pattern ASSET_PATH = Pattern.compile("(?:/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)+");
    private static final int MAX_VERSION_BYTES = 66;
    private static final int MAX_FILES = 256;
    private static final int MAX_FILE_BYTES = 8 * 1024 * 1024;
    private static final int MAX_SITE_BYTES = 24 * 1024 * 1024;
    private final URI home;
    private final Path file;
    private volatile Snapshot latest;
    private volatile boolean primed;

    SiteCache(URI home, Path file) {
        this.home = home;
        this.file = file;
    }

    static final class Asset {
        final byte[] bytes;
        final String digest;

        Asset(byte[] bytes) {
            this.bytes = bytes;
            this.digest = sha256(bytes);
        }
    }

    static final class Snapshot {
        final String releaseId;
        private final Map<String, Asset> assets;

        Snapshot(String releaseId, Map<String, Asset> assets) {
            this.releaseId = releaseId;
            this.assets = Collections.unmodifiableMap(assets);
        }

        Asset get(String key) {
            int query = key.indexOf('?');
            return assets.get(query != -1 ? key.substring(0, query) : key);
        }
    }

    static boolean isReleaseId(String value) {
        return value != null && RELEASE_ID.matcher(value).matches();
    }

    static String key(URI uri) {
        String path = uri.normalize().getRawPath();
        if (path == null || path.isEmpty() || path.equals("/") || path.equals(HOME)) return HOME;
        if (path.equals(GUIDE)) return GUIDE;
        return uri.getRawQuery() == null ? path : path + "?" + uri.getRawQuery();
    }

    static String type(String key) {
        String path = key.split("\\?", 2)[0];
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js") || path.endsWith(".mjs")) return "application/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".gif")) return "image/gif";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
        if (path.equals("/LICENSE")) return "text/plain";
        return null;
    }

    Snapshot current() {
        return latest;
    }

    boolean isLoaded() {
        return primed;
    }

    private static boolean isCompleteRelease(String releaseId, Map<String, Asset> entries) {
        if (!isReleaseId(releaseId) || !entries.containsKey(HOME) || !entries.containsKey(GUIDE)) return false;
        // The release ID hashes the ordered inventory before the generator stamps the two HTML files.
        String stamp = "\n    <meta name=\"ezms-release\" content=\"" + releaseId + "\">";
        StringBuilder inventory = new StringBuilder();
        for (Map.Entry<String, Asset> entry : entries.entrySet()) {
            String path = entry.getKey();
            Asset asset = entry.getValue();
            String digest = asset.digest;
            if (path.equals(HOME) || path.equals(GUIDE)) {
                // Preserve the original bytes when removing the ASCII stamp, regardless of text encoding.
                String html = new String(asset.bytes, StandardCharsets.ISO_8859_1);
                int head = html.indexOf("<head>");
                if (head < 0 || !html.startsWith(stamp, head + "<head>".length())) return false;
                int start = head + "<head>".length();
                String unstamped = html.substring(0, start) + html.substring(start + stamp.length());
                digest = sha256(unstamped.getBytes(StandardCharsets.ISO_8859_1));
            }
            inventory.append(digest).append(' ').append(path).append('\n');
        }
        return releaseId.equals(sha256(inventory.toString().getBytes(StandardCharsets.US_ASCII)));
    }

    synchronized void read() throws IOException {
        if (primed) return;
        Map<String, Asset> entries = new LinkedHashMap<>();
        try (ZipFile zip = new ZipFile(file.toFile())) {
            if (zip.size() > MAX_FILES) return;
            int bytes = 0;
            for (ZipEntry entry : Collections.list(zip.entries())) {
                String path = "/" + entry.getName();
                if (!ASSET_PATH.matcher(path).matches() || type(path) == null || entries.containsKey(path)) return;
                try (InputStream in = zip.getInputStream(entry)) {
                    byte[] data = readBytes(in, MAX_FILE_BYTES);
                    bytes += data.length;
                    if (bytes > MAX_SITE_BYTES) return;
                    entries.put(path, new Asset(data));
                }
            }
            String releaseId = zip.getComment();
            if (isCompleteRelease(releaseId, entries)) latest = new Snapshot(releaseId, entries);
        } catch (IOException e) {
            if (Files.exists(file)) throw e;
        } finally {
            primed = true;
        }
    }

    synchronized void refresh() throws IOException, InterruptedException {
        read();
        Snapshot old = latest;
        String releaseId = new String(download(home.resolve("/ezms-site-version.txt"), MAX_VERSION_BYTES),
            StandardCharsets.US_ASCII).trim();
        if (!isReleaseId(releaseId)) throw new IOException("Invalid site version");
        if (old != null && releaseId.equals(old.releaseId)) return;

        String manifest = new String(download(home.resolve("/ezms-release.txt"), MAX_FILE_BYTES), StandardCharsets.UTF_8);
        String[] lines = manifest.split("\\R");
        if (lines.length < 3 || lines.length > MAX_FILES + 1 || !releaseId.equals(lines[0])) {
            throw new IOException("Site release does not match advertised version");
        }
        Map<String, String> inventory = new LinkedHashMap<>();
        for (int i = 1; i < lines.length; i++) {
            String[] fields = lines[i].split(" ", 2);
            if (fields.length != 2 || !isReleaseId(fields[0]) || !ASSET_PATH.matcher(fields[1]).matches()
                || type(fields[1]) == null || inventory.putIfAbsent(fields[1], fields[0]) != null) {
                throw new IOException("Invalid site release inventory");
            }
        }
        if (!inventory.containsKey(HOME) || !inventory.containsKey(GUIDE)) throw new IOException("Incomplete site release");

        Map<String, Asset> updated = new LinkedHashMap<>();
        List<Callable<Asset>> tasks = new ArrayList<>();
        AtomicInteger bytes = new AtomicInteger();
        inventory.forEach((path, digest) -> tasks.add(() -> {
            Asset asset = old == null ? null : old.get(path);
            if (asset == null || !asset.digest.equals(digest)) {
                // The checksum ties every response to the release even when CDN caches disagree.
                URI url = path.equals(HOME) ? home : home.resolve(path);
                asset = new Asset(download(url, MAX_FILE_BYTES));
                if (!asset.digest.equals(digest)) throw new IOException("Release checksum mismatch for " + path);
            }
            if (bytes.addAndGet(asset.bytes.length) > MAX_SITE_BYTES) throw new IOException("Site cache is too large");
            return asset;
        }));

        ExecutorService workers = Executors.newFixedThreadPool(8);
        try {
            List<Future<Asset>> results = workers.invokeAll(tasks, 25, TimeUnit.SECONDS);
            int i = 0;
            for (String path : inventory.keySet()) {
                Future<Asset> result = results.get(i++);
                if (result.isCancelled()) throw new IOException("Site update timed out");
                updated.put(path, result.get());
            }
        } catch (ExecutionException e) {
            throw new IOException("Site release unavailable", e.getCause());
        } finally {
            workers.shutdownNow();
        }
        if (!isCompleteRelease(releaseId, updated)) throw new IOException("Incomplete site release");
        save(releaseId, updated);
        latest = new Snapshot(releaseId, updated);
    }

    private static byte[] download(URI url, int maxBytes) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) url.toURL().openConnection();
        connection.setConnectTimeout(4000);
        connection.setReadTimeout(5000);
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setRequestProperty("Cache-Control", "no-cache");
        try {
            int status = connection.getResponseCode();
            if (status != 200) throw new IOException("HTTP " + status + " for " + url.getPath());
            try (InputStream in = connection.getInputStream()) {
                return readBytes(in, maxBytes);
            }
        } finally {
            connection.disconnect();
        }
    }

    private static String sha256(byte[] bytes) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
            char[] hex = "0123456789abcdef".toCharArray();
            char[] value = new char[digest.length * 2];
            for (int i = 0; i < digest.length; i++) {
                value[i * 2] = hex[(digest[i] & 0xff) >>> 4];
                value[i * 2 + 1] = hex[digest[i] & 0xf];
            }
            return new String(value);
        } catch (NoSuchAlgorithmException e) {
            throw new AssertionError(e);
        }
    }

    private static byte[] readBytes(InputStream in, int maxBytes) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[Math.min(8192, maxBytes + 1)];
        for (int n; (n = in.read(buffer)) != -1;) {
            if (out.size() + n > maxBytes) throw new IOException("Site resource is too large");
            out.write(buffer, 0, n);
        }
        return out.toByteArray();
    }

    private void save(String releaseId, Map<String, Asset> entries) throws IOException {
        Path temp = Files.createTempFile(file.getParent(), "ezms-", ".tmp");
        try {
            try (ZipOutputStream out = new ZipOutputStream(Files.newOutputStream(temp))) {
                out.setComment(releaseId);
                for (Map.Entry<String, Asset> entry : entries.entrySet()) {
                    ZipEntry zipEntry = new ZipEntry(entry.getKey().substring(1));
                    out.putNextEntry(zipEntry);
                    out.write(entry.getValue().bytes);
                    out.closeEntry();
                }
            }
            Files.move(temp, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(temp);
        }
    }
}
