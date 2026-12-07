package com.tns;

import java.io.File;
import java.io.IOException;
import java.util.regex.Pattern;

/**
 * Removes the V8 code caches older runtimes wrote beside their sources
 * ({@code <source>.cache} and {@code <source>.mcache}, plus their write
 * temporaries). Nothing reads them any more. Runs once per install, off the
 * boot path; the marker lives outside the app directory, which asset
 * extraction replaces, and outside the code cache directory, which the system
 * empties on upgrade.
 */
final class LegacyCodeCaches {
    private static final String MARKER = ".ns-legacy-code-caches-removed";
    private static final Pattern CACHE = Pattern.compile("(.+\\.m?js)\\.m?cache");
    private static final Pattern TEMPORARY = Pattern.compile(".+\\.m?js\\.m?cache\\.ns-[A-Za-z0-9]{6}");

    private LegacyCodeCaches() {
    }

    static void removeOnce(final File filesDir, final Logger logger) {
        final File marker = new File(filesDir, MARKER);
        if (marker.exists()) {
            return;
        }
        Thread thread = new Thread(new Runnable() {
            @Override
            public void run() {
                android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND);
                int removed = removeUnder(new File(filesDir, "app"));
                try {
                    marker.createNewFile();
                } catch (IOException e) {
                    // Retried on the next launch.
                }
                if (logger != null && logger.isEnabled()) {
                    logger.write("Removed " + removed + " legacy code cache files");
                }
            }
        }, "ns-legacy-cache-sweep");
        thread.setDaemon(true);
        thread.start();
    }

    private static int removeUnder(File dir) {
        File[] children = dir.listFiles();
        if (children == null) {
            return 0;
        }
        int removed = 0;
        for (File child : children) {
            if (child.isDirectory()) {
                if (!isSymbolicLink(child)) {
                    removed += removeUnder(child);
                }
                continue;
            }
            String name = child.getName();
            java.util.regex.Matcher cache = CACHE.matcher(name);
            boolean legacy = TEMPORARY.matcher(name).matches() ||
                    (cache.matches() && new File(dir, cache.group(1)).isFile());
            if (legacy && child.delete()) {
                removed++;
            }
        }
        return removed;
    }

    private static boolean isSymbolicLink(File file) {
        try {
            File parent = file.getParentFile().getCanonicalFile();
            return !file.getCanonicalFile().equals(new File(parent, file.getName()));
        } catch (IOException e) {
            return true;
        }
    }
}
