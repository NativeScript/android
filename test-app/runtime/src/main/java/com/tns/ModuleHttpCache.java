package com.tns;

import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * The HTTP module loader's cache controls on the Java side: the startup state
 * (app config + launch options), wiping the cache, and the Clear-Site-Data
 * response header. The live on/off switch
 * is native (HttpLoader.cpp), which reads {@link #isEnabledAtStartup()} once.
 *
 * Only the OkHttp transport has a cache. Wipes still clear the on-disk
 * directory when OkHttp is absent or its client was never created, since an
 * earlier run may have filled it.
 */
final class ModuleHttpCache {
    private ModuleHttpCache() {
    }

    /**
     * Guards creating the OkHttp client and every wipe, so a wipe never deletes
     * files under a cache that is being opened.
     */
    static final Object LOCK = new Object();

    // Launch options are files the CLI creates empty in /data/local/tmp, the
    // convention of <appId>-debugbreak: the app can open such a file but not
    // delete it, so it consumes an option by writing to it, and only an empty
    // file is in effect.
    static final String NO_CACHE_LAUNCH_OPTION = "nativescript-no-module-cache";
    static final String CLEAR_CACHE_LAUNCH_OPTION = "nativescript-clear-module-cache";
    private static final File LAUNCH_OPTION_DIR = new File("/data/local/tmp");

    private static volatile boolean enabledAtStartup = true;

    /** Read through JNI by HttpLoader, once per process. */
    static boolean isEnabledAtStartup() {
        return enabledAtStartup;
    }

    /**
     * Applies the app config and consumes the launch options. Runs once, on the
     * main thread, before the runtime can fetch anything: a later read could
     * consume an option the CLI wrote for the next launch.
     */
    static void readStartupOptions(StaticConfiguration config) {
        boolean enabled = config.appConfig == null || config.appConfig.getModuleHttpCache();
        // A release app without allowRemoteModules loads no HTTP module, so it
        // skips looking for launch options at every start.
        boolean loadsHttpModules = config.isDebuggable
                || (config.appConfig != null && config.appConfig.getAllowRemoteModules());
        if (loadsHttpModules && config.appName != null && Runtime.isMainProcess(config.appName)) {
            if (consumeLaunchOption(config.appName, NO_CACHE_LAUNCH_OPTION)) {
                enabled = false;
            }
            if (consumeLaunchOption(config.appName, CLEAR_CACHE_LAUNCH_OPTION)) {
                try {
                    clear();
                } catch (IOException e) {
                    Log.w("JS", "HTTP modules: could not clear the module cache at launch: " + e);
                }
            }
        }
        enabledAtStartup = enabled;
    }

    private static boolean consumeLaunchOption(String appName, String option) {
        File file = new File(LAUNCH_OPTION_DIR, appName + "-" + option);
        if (!file.isFile() || file.length() != 0) {
            return false;
        }
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write('1');
        } catch (IOException | SecurityException e) {
            // Applied anyway; it stays in effect at later launches until the
            // CLI removes or rewrites the file.
            Log.w("JS", "HTTP modules: could not consume launch option " + file + ": " + e);
        }
        return true;
    }

    /** Wipes the whole module cache. Durable once this returns. */
    static void clear() throws IOException {
        synchronized (LOCK) {
            if (OkHttpModuleFetcher.isAvailable() && OkHttpModuleFetcher.clearClientCache(null)) {
                return;
            }
            File dir = Runtime.getModuleHttpCacheDir();
            if (dir != null) {
                deleteContents(dir);
            }
        }
    }

    /**
     * Clears what the cache holds for {@code url}'s origin, or the whole cache
     * when there is no open cache to pick one origin's entries from.
     */
    static void clearOrigin(String url) throws IOException {
        String origin = originOf(url);
        synchronized (LOCK) {
            if (origin != null && OkHttpModuleFetcher.isAvailable()
                    && OkHttpModuleFetcher.clearClientCache(origin)) {
                return;
            }
            clear();
        }
    }

    /**
     * Honours Clear-Site-Data on a module response. Call once the response body
     * was read and closed: the cache commits an entry when its body closes, and
     * the carrier's own entry must not survive, or every hit on it would clear
     * the cache again.
     */
    static void onClearSiteData(List<String> headerValues, String responseUrl) {
        if (!clearSiteDataClearsCache(headerValues)) {
            return;
        }
        try {
            clearOrigin(responseUrl);
        } catch (IOException e) {
            Log.w("JS", "HTTP modules: could not honour Clear-Site-Data from " + responseUrl + ": " + e);
        }
    }

    /** {@link #onClearSiteData} for the platform transport. */
    static void onPlatformResponse(HttpURLConnection connection) {
        Map<String, List<String>> fields = connection.getHeaderFields();
        if (fields == null) {
            return;
        }
        for (Map.Entry<String, List<String>> field : fields.entrySet()) {
            if ("Clear-Site-Data".equalsIgnoreCase(field.getKey())) {
                onClearSiteData(field.getValue(), connection.getURL().toString());
            }
        }
    }

    /**
     * Whether Clear-Site-Data header lines name the {@code "cache"} or
     * {@code "*"} type. Types are quoted strings; an unquoted one is ignored,
     * as browsers do.
     */
    static boolean clearSiteDataClearsCache(List<String> values) {
        if (values == null) {
            return false;
        }
        for (String value : values) {
            if (value == null) {
                continue;
            }
            for (String type : value.split(",")) {
                String trimmed = type.trim();
                if (trimmed.equals("\"cache\"") || trimmed.equals("\"*\"")) {
                    return true;
                }
            }
        }
        return false;
    }

    /** "scheme://host:port", the port spelled out even when it is the default, or null. */
    static String originOf(String url) {
        try {
            URI uri = new URI(url);
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme == null || host == null) {
                return null;
            }
            scheme = scheme.toLowerCase(Locale.ROOT);
            int port = uri.getPort();
            if (port < 0) {
                port = "https".equals(scheme) ? 443 : "http".equals(scheme) ? 80 : -1;
            }
            return scheme + "://" + host.toLowerCase(Locale.ROOT) + ":" + port;
        } catch (URISyntaxException e) {
            return null;
        }
    }

    private static void deleteContents(File dir) throws IOException {
        File[] children = dir.listFiles();
        if (children == null) {
            return;
        }
        IOException failure = null;
        for (File child : children) {
            if (child.isDirectory()) {
                try {
                    deleteContents(child);
                } catch (IOException e) {
                    failure = e;
                }
            }
            if (!child.delete() && child.exists()) {
                failure = new IOException("could not delete " + child);
            }
        }
        if (failure != null) {
            throw failure;
        }
    }
}
