package com.tns;

import java.io.File;
import java.io.IOException;

class Module {
    private static String ApplicationFilesPath;

    public static void init(File applicationFilesDir) throws IOException {
        if (ApplicationFilesPath == null) {
            ApplicationFilesPath = applicationFilesDir.getCanonicalPath();
        }
    }

    static String getApplicationFilesPath() {
        return ApplicationFilesPath;
    }

    /**
     * Resolves an entry-module path for runModule. A non-absolute, scheme-less
     * name is an app-root-relative module name (the @JavaScriptImplementation
     * convention) and resolves as require() resolves it, so the native side
     * only ever receives a loadable identity: an absolute path or a URL.
     * Missing entries throw here, with require's wording.
     */
    static String resolveEntryPath(String path) {
        if (path.isEmpty() || path.contains("://")) {
            return path;
        }
        if (path.startsWith("/")) {
            return resolveEntry(path);
        }
        String relative = (path.startsWith("./") || path.startsWith("../") || path.startsWith("~/"))
                          ? path
                          : "./" + path;
        return resolveEntry(relative);
    }

    static String bootstrapApp() {
        // 1. package.json's `main`, 2. index.js, 3. bootstrap.js
        String notFoundMessage = "Application entry point file not found. Please specify the file in package.json otherwise make sure the file index.js or bootstrap.js exists.\\nIf using typescript make sure your entry point file is transpiled to javascript.";

        try {
            String main = resolveMainEntry();
            return main != null ? main : resolveEntry("./bootstrap");
        } catch (NativeScriptException ex) {
            throw new NativeScriptException(notFoundMessage, ex);
        }
    }

    // The app root resolved as a package directory; null when nothing is
    // found there, a NativeScriptException when its package.json is invalid.
    private static native String resolveMainEntry();

    // A worker-style entry name ("./", "../", "~/" or absolute) from the app
    // root; a NativeScriptException with require's message when it does not
    // resolve to a file.
    private static native String resolveEntry(String specifier);
}
