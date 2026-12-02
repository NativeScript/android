package com.tns;

import java.io.File;
import java.io.IOException;

/**
 * The HTTP module loader's cache controls on the Java side: the startup state
 * and wiping the cache. The live on/off switch is native (HttpLoader.cpp),
 * which reads {@link #isEnabledAtStartup()} once.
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

    private static volatile boolean enabledAtStartup = true;

    /** Read through JNI by HttpLoader, once per process. */
    static boolean isEnabledAtStartup() {
        return enabledAtStartup;
    }

    /**
     * Applies the app config. Runs once, on the main thread, before the
     * runtime can fetch anything.
     */
    static void readStartupOptions(StaticConfiguration config) {
        enabledAtStartup = config.appConfig == null || config.appConfig.getModuleHttpCache();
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
