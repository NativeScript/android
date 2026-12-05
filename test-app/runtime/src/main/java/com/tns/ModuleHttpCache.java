package com.tns;

import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * The HTTP module loader's cache controls on the Java side: the startup state
 * (app config + launch options) and clearing the cache. The live on/off switch
 * and Clear-Site-Data are native; the loader reads {@link #isEnabledAtStartup()}
 * once.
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
            if (OkHttpModuleFetcher.isAvailable() && OkHttpModuleFetcher.clearClientCache()) {
                return;
            }
            File dir = Runtime.getModuleHttpCacheDir();
            if (dir != null) {
                deleteContents(dir);
            }
        }
    }

    /**
     * Removes what the open cache holds for {@code origin} (a WHATWG origin such
     * as {@code https://example.com:8443}). Durable once this returns. Without an
     * open cache there is nothing to remove.
     */
    static void clearOrigin(String origin) throws IOException {
        synchronized (LOCK) {
            if (OkHttpModuleFetcher.isAvailable()) {
                OkHttpModuleFetcher.clearClientCacheOrigin(origin);
            }
        }
    }

    /** Every Clear-Site-Data value of the platform transport's response, unparsed. */
    static String[] clearSiteDataValues(HttpURLConnection connection) {
        List<String> values = new ArrayList<>();
        Map<String, List<String>> fields = connection.getHeaderFields();
        if (fields != null) {
            for (Map.Entry<String, List<String>> field : fields.entrySet()) {
                if ("Clear-Site-Data".equalsIgnoreCase(field.getKey()) && field.getValue() != null) {
                    values.addAll(field.getValue());
                }
            }
        }
        return values.toArray(new String[0]);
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
