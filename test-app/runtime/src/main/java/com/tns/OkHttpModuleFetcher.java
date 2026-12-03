package com.tns;

import java.io.File;
import java.io.IOException;
import java.util.concurrent.TimeUnit;

/**
 * The HTTP module loader's transport when the app ships OkHttp (okhttp3), driven
 * synchronously from HttpLoader's fetch threads over JNI.
 *
 * okhttp3 is compileOnly: {@link #isAvailable()} must answer true before
 * anything else here runs. Outside the private nested Client class no field or
 * method signature names an okhttp3 type, and Client loads only once a fetch
 * runs. Only calls present in OkHttp 3.x through 5.x are used.
 */
final class OkHttpModuleFetcher {
    private OkHttpModuleFetcher() {
    }

    private static final long CACHE_MAX_BYTES = 256L * 1024 * 1024;

    /** Read by HttpLoader through JNI. {@code body} is null when reading the body failed. */
    static final class Result {
        final int status;
        final String contentType;
        final byte[] body;

        Result(int status, String contentType, byte[] body) {
            this.status = status;
            this.contentType = contentType;
            this.body = body;
        }
    }

    // Cleared when a fetch hits a LinkageError: the app's OkHttp lacks a call
    // used here, and the loader falls back to HttpURLConnection for good.
    private static volatile boolean available = detect();

    // A class literal rather than Class.forName("okhttp3..."): R8 renames
    // okhttp3 classes in apps that shrink, and the literal is renamed with them.
    private static boolean detect() {
        try {
            return okhttp3.OkHttpClient.class != null;
        } catch (LinkageError e) {
            return false;
        }
    }

    static boolean isAvailable() {
        return available;
    }

    /**
     * One GET of {@code url}, following redirects within the same protocol.
     * {@code timeoutMs} bounds the connect and each read; {@code defaultTimeoutMs}
     * and {@code maxIdleConnections} configure the shared client on the first call
     * only. Null, without throwing, when this OkHttp version is missing a call used
     * here; {@link #isAvailable()} is false from then on.
     */
    static Result fetch(String url, int timeoutMs, int defaultTimeoutMs, int maxIdleConnections)
            throws IOException {
        try {
            return Client.fetch(url, timeoutMs, defaultTimeoutMs, maxIdleConnections);
        } catch (LinkageError e) {
            available = false;
            android.util.Log.w("JS", "HTTP modules: the app's OkHttp is incompatible; using HttpURLConnection instead: " + e);
            return null;
        }
    }

    private static final class Client {
        // An okhttp3.OkHttpClient, typed Object to keep okhttp3 out of member
        // signatures. Never an app-configured client: its interceptors, cache
        // or pool would change what a module fetch does.
        private static Object client;
        private static int clientTimeoutMs;

        private static synchronized okhttp3.OkHttpClient base(int timeoutMs, int maxIdleConnections) {
            if (client == null) {
                okhttp3.OkHttpClient.Builder builder = new okhttp3.OkHttpClient.Builder()
                        .connectionPool(new okhttp3.ConnectionPool(maxIdleConnections, 5, TimeUnit.MINUTES))
                        .connectTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                        .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                        .followRedirects(true)
                        // HttpURLConnection never follows a redirect that changes protocol.
                        .followSslRedirects(false);
                File cacheDir = Runtime.getModuleHttpCacheDir();
                if (cacheDir != null) {
                    builder.cache(new okhttp3.Cache(cacheDir, CACHE_MAX_BYTES));
                }
                client = builder.build();
                clientTimeoutMs = timeoutMs;
            }
            return (okhttp3.OkHttpClient) client;
        }

        static Result fetch(String url, int timeoutMs, int defaultTimeoutMs, int maxIdleConnections)
                throws IOException {
            okhttp3.OkHttpClient http = base(defaultTimeoutMs, maxIdleConnections);
            if (timeoutMs != clientTimeoutMs) {
                // Shares the pool and the cache with the base client.
                http = http.newBuilder()
                        .connectTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                        .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                        .build();
            }
            okhttp3.Request request = new okhttp3.Request.Builder()
                    .url(url)
                    .header("Accept", "application/javascript, text/javascript, */*;q=0.1")
                    // Also turns off OkHttp's transparent gzip.
                    .header("Accept-Encoding", "identity")
                    .header("User-Agent", "NativeScript-HTTP-ESM")
                    .build();
            okhttp3.Response response = http.newCall(request).execute();
            try {
                byte[] body;
                okhttp3.ResponseBody responseBody = response.body();
                if (responseBody == null) {
                    body = new byte[0];
                } else {
                    try {
                        body = responseBody.bytes();
                    } catch (IOException e) {
                        body = null;
                    }
                }
                return new Result(response.code(), response.header("Content-Type"), body);
            } finally {
                response.close();
            }
        }
    }
}
