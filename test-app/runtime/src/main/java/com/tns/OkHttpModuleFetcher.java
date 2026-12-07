package com.tns;

import java.io.File;
import java.io.IOException;
import java.util.concurrent.TimeUnit;

/**
 * The HTTP module loader's transport when the app ships OkHttp (okhttp3), driven
 * synchronously over JNI by the native transport in HttpLoader.cpp.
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

    /**
     * Read by HttpLoader through JNI. {@code body} is null when reading the body
     * failed. {@code clearSiteData} holds every Clear-Site-Data value of the final
     * response, unparsed.
     */
    static final class Result {
        final int status;
        final String contentType;
        final byte[] body;
        final String finalUrl;
        final String[] clearSiteData;

        Result(int status, String contentType, byte[] body, String finalUrl, String[] clearSiteData) {
            this.status = status;
            this.contentType = contentType;
            this.body = body;
            this.finalUrl = finalUrl;
            this.clearSiteData = clearSiteData;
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
     * One GET of {@code url}, following redirects within the same protocol, with
     * {@code headers} (alternating names and values) added in order.
     * {@code timeoutMs} bounds the connect and each read; the shared client is
     * configured with the first call's {@code timeoutMs} and
     * {@code maxIdleConnections}. {@code useCache} false neither reads nor writes
     * the cache. Null, without throwing, when this OkHttp version is missing a
     * call used here; {@link #isAvailable()} is false from then on.
     */
    static Result fetch(String url, String[] headers, int timeoutMs, int maxIdleConnections,
                        boolean useCache) throws IOException {
        try {
            return Client.fetch(url, headers, timeoutMs, maxIdleConnections, useCache);
        } catch (LinkageError e) {
            available = false;
            android.util.Log.w("JS", "HTTP modules: the app's OkHttp is incompatible; using HttpURLConnection instead: " + e);
            return null;
        }
    }

    /**
     * Empties the client's cache. False when there is no client yet or no cache
     * to clear through it; the caller then deletes the files itself. Call under
     * {@link ModuleHttpCache#LOCK}.
     */
    static boolean clearClientCache() throws IOException {
        try {
            return Client.clearCache();
        } catch (LinkageError e) {
            available = false;
            return false;
        }
    }

    /**
     * Removes the client's cache entries whose URL has the scheme, host and port
     * of {@code origin}. Nothing to do when there is no client yet or it has no
     * cache. Call under {@link ModuleHttpCache#LOCK}.
     */
    static void clearClientCacheOrigin(String origin) throws IOException {
        try {
            Client.clearCacheOrigin(origin);
        } catch (LinkageError e) {
            available = false;
        }
    }

    private static final class Client {
        // An okhttp3.OkHttpClient, typed Object to keep okhttp3 out of member
        // signatures. Never an app-configured client: its interceptors, cache
        // or pool would change what a module fetch does.
        // Created under ModuleHttpCache.LOCK and published last, after the
        // fields below, so a fetch that reads it non-null needs no lock.
        private static volatile Object client;
        // The same client without the cache, sharing its pool: a fetch with the
        // cache off. A per-request no-store directive would also keep a response
        // out of the cache, but it would put no-store on the wire.
        private static volatile Object uncachedClient;
        private static int clientTimeoutMs;

        private static okhttp3.OkHttpClient base(int timeoutMs, int maxIdleConnections, boolean useCache) {
            Object created = client;
            if (created == null) {
                synchronized (ModuleHttpCache.LOCK) {
                    if (client == null) {
                        create(timeoutMs, maxIdleConnections);
                    }
                    created = client;
                }
            }
            return (okhttp3.OkHttpClient) (useCache ? created : uncachedClient);
        }

        private static void create(int timeoutMs, int maxIdleConnections) {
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
            okhttp3.OkHttpClient built = builder.build();
            uncachedClient = built.newBuilder().cache(null).build();
            clientTimeoutMs = timeoutMs;
            client = built;
        }

        private static okhttp3.Cache openCache() {
            Object created = client;
            return created != null ? ((okhttp3.OkHttpClient) created).cache() : null;
        }

        static boolean clearCache() throws IOException {
            okhttp3.Cache cache = openCache();
            if (cache == null) {
                return false;
            }
            // Removing an entry deletes its files at once, so the wipe outlives
            // a process kill; the flush also persists the journal's record of it.
            cache.evictAll();
            cache.flush();
            return true;
        }

        static void clearCacheOrigin(String origin) throws IOException {
            okhttp3.Cache cache = openCache();
            if (cache == null) {
                return;
            }
            // Cache keys are HttpUrl strings, which can hold characters
            // java.net.URI rejects, such as a raw | in the query.
            okhttp3.HttpUrl originUrl = okhttp3.HttpUrl.parse(origin);
            if (originUrl == null) {
                throw new IOException("not an HTTP origin: " + origin);
            }
            for (java.util.Iterator<String> urls = cache.urls(); urls.hasNext(); ) {
                okhttp3.HttpUrl entry = okhttp3.HttpUrl.parse(urls.next());
                if (entry != null && entry.port() == originUrl.port()
                        && entry.scheme().equals(originUrl.scheme())
                        && entry.host().equals(originUrl.host())) {
                    urls.remove();
                }
            }
            cache.flush();
        }

        static Result fetch(String url, String[] headers, int timeoutMs, int maxIdleConnections,
                            boolean useCache) throws IOException {
            okhttp3.OkHttpClient http = base(timeoutMs, maxIdleConnections, useCache);
            if (timeoutMs != clientTimeoutMs) {
                // Shares the pool, and the cache if any, with the base client.
                http = http.newBuilder()
                        .connectTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                        .readTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                        .build();
            }
            // An Accept-Encoding among the headers also turns off OkHttp's
            // transparent gzip.
            okhttp3.Request.Builder request = new okhttp3.Request.Builder().url(url);
            for (int i = 0; i + 1 < headers.length; i += 2) {
                request.addHeader(headers[i], headers[i + 1]);
            }
            okhttp3.Response response = http.newCall(request.build()).execute();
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
                // Unredirected, the URL stays as requested: HttpUrl respells it
                // (lowercase host, no default port), and the loader checks the
                // final URL against its own spelling.
                String finalUrl = response.priorResponse() == null
                        ? url : response.request().url().toString();
                return new Result(response.code(), response.header("Content-Type"), body, finalUrl,
                        response.headers("Clear-Site-Data").toArray(new String[0]));
            } finally {
                response.close();
            }
        }
    }
}
