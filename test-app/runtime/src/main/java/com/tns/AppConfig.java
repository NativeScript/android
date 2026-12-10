package com.tns;

import java.io.File;
import org.json.JSONObject;
import org.json.JSONArray;
import android.os.Build;
import android.util.Log;

class AppConfig {
    protected enum KnownKeys {
        V8FlagsKey("v8Flags", "--expose_gc"),
        CodeCacheKey("codeCache", false),
        ProfilerOutputDirKey("profilerOutputDir", ""),
        GcThrottleTime("gcThrottleTime", 0),
        MemoryCheckInterval("memoryCheckInterval", 0),
        FreeMemoryRatio("freeMemoryRatio", 0.0),
        Profiling("profiling", ""),
        HandleTimeZoneChanges("handleTimeZoneChanges", false),
        MaxLogcatObjectSize("maxLogcatObjectSize", 1024),
        ForceLog("forceLog", false),
        DiscardUncaughtJsExceptions("discardUncaughtJsExceptions", false),
        EnableLineBreakpoins("enableLineBreakpoints", false),
        EnableMultithreadedJavascript("enableMultithreadedJavascript", false),
        UncaughtErrorPolicy("uncaughtErrorPolicy", "report"),
        InterfaceProxies("interfaceProxies", false),
        WarnRuntimeGeneratedClasses("warnRuntimeGeneratedClasses", false),
        WrapperLifetimeMode("mode", "resurrecting"),
        WrapperLifetimeScope("scope", "extended");

        private final String name;
        private final Object defaultValue;

        KnownKeys(String name, Object defaultValue) {
            this.name = name;
            this.defaultValue = defaultValue;
        }

        public String getName() {
            return name;
        }
        public Object getDefaultValue() {
            return defaultValue;
        }
    }

    private final static String AndroidKey = "android";
    private final static String SecurityKey = "security";
    // Top level, like iOS, so one app config selects the mode on both platforms.
    private final static String WrapperLifetimeKey = "wrapperLifetime";
    // Top level, next to security, like iOS.
    private final static String ModuleHttpCacheKey = "moduleHttpCache";
    private final static String EnforceImportAttributesKey = "enforceImportAttributes";
    private final static String AppSchemeOriginsKey = "appSchemeOrigins";

    private final Object[] values;
    
    // Security config
    private boolean allowRemoteModules = false;
    // Null when the list is not in force (absent, not an array, or empty);
    // otherwise one slot per item, null for an item that is not a string.
    // Items are kept raw: the native gate decides what each one matches.
    private String[] remoteModuleAllowlist = null;

    private boolean moduleHttpCache = true;
    private boolean enforceImportAttributes = false;
    private boolean appSchemeOrigins = false;

    private final static String ModuleFetchConcurrencyKey = "moduleFetchConcurrency";
    private final static int MaxModuleFetchConcurrency = 64;
    // { loopback, remote }; 0 leaves the runtime's default for that host class.
    private final int[] moduleFetchConcurrency = {0, 0};

    private final static String HeapGrowthKey = "heapGrowth";
    private boolean heapGrowth = true;
    private double heapGrowthReserveFraction = 0.25;
    // 0 lets the device decide.
    private double heapGrowthMaxOldGenerationSizeMb = 0;

    public AppConfig(File appDir) {
        values = makeDefaultOptions();
        File packageInfo = new File(appDir, "/app/package.json");
        if (!packageInfo.exists()) {
            return;
        }

        JSONObject rootObject;
        try {
            rootObject = FileSystem.readJSONFile(packageInfo);
            if (rootObject != null) {
                // First, and never throwing: a malformed key further down ends
                // the whole read.
                if (rootObject.has(WrapperLifetimeKey)) {
                    readWrapperLifetime(rootObject.opt(WrapperLifetimeKey));
                }
                if (rootObject.has(ModuleHttpCacheKey)) {
                    Object value = rootObject.opt(ModuleHttpCacheKey);
                    if (value instanceof Boolean) {
                        moduleHttpCache = (Boolean) value;
                    } else if (value instanceof Number) {
                        // As iOS reads it: 0 is false, any other number true.
                        moduleHttpCache = ((Number) value).doubleValue() != 0;
                    } else {
                        Log.w("JS", String.format("moduleHttpCache must be a boolean, not %s; the HTTP module cache stays enabled.", JSONObject.quote(String.valueOf(value))));
                    }
                }
                if (rootObject.has(EnforceImportAttributesKey)) {
                    Object value = rootObject.opt(EnforceImportAttributesKey);
                    if (value instanceof Boolean) {
                        enforceImportAttributes = (Boolean) value;
                    } else {
                        Log.w("JS", String.format("enforceImportAttributes must be a boolean, not %s; import attributes stay unenforced.", JSONObject.quote(String.valueOf(value))));
                    }
                }
                if (rootObject.has(AppSchemeOriginsKey)) {
                    Object value = rootObject.opt(AppSchemeOriginsKey);
                    if (value instanceof Boolean) {
                        appSchemeOrigins = (Boolean) value;
                    } else {
                        Log.w("JS", String.format("appSchemeOrigins must be a boolean, not %s; modules keep file:// origins.", JSONObject.quote(String.valueOf(value))));
                    }
                }

                // Parse security configuration
                if (rootObject.has(SecurityKey)) {
                    JSONObject securityObject = rootObject.getJSONObject(SecurityKey);
                    if (securityObject.has("allowRemoteModules")) {
                        allowRemoteModules = securityObject.getBoolean("allowRemoteModules");
                    }
                    JSONArray allowlist = securityObject.optJSONArray("remoteModuleAllowlist");
                    if (allowlist != null && allowlist.length() > 0) {
                        String[] items = new String[allowlist.length()];
                        for (int i = 0; i < items.length; i++) {
                            // Not optString: it turns 42 into "42" and null into "null".
                            Object item = allowlist.opt(i);
                            items[i] = item instanceof String ? (String) item : null;
                        }
                        remoteModuleAllowlist = items;
                    }
                }
                
                if (rootObject.has(KnownKeys.Profiling.getName())) {
                    String profiling = rootObject.getString(KnownKeys.Profiling.getName());
                    values[KnownKeys.Profiling.ordinal()] = profiling;
                }
                if (rootObject.has(KnownKeys.DiscardUncaughtJsExceptions.getName())) {
                    boolean discard = rootObject.getBoolean(KnownKeys.DiscardUncaughtJsExceptions.getName());
                    if (discard) {
                        // Legacy routing (__onDiscardedError) is preserved for the transition.
                        values[KnownKeys.DiscardUncaughtJsExceptions.ordinal()] = true;
                        Log.w("JS", "discardUncaughtJsExceptions is deprecated: uncaught JS errors no longer crash the app by default. Remove the flag, or use uncaughtErrorPolicy.");
                    } else {
                        // `false` used to mean "crash on uncaught errors" (the old
                        // default). It is NOT mapped to uncaughtErrorPolicy: "throw" -
                        // set that explicitly if crashing is desired.
                        Log.w("JS", "discardUncaughtJsExceptions is deprecated and `false` is ignored: uncaught JS errors are reported without crashing by default. Set uncaughtErrorPolicy: \"throw\" to restore the old crashing behavior.");
                    }
                }
                if (rootObject.has(KnownKeys.UncaughtErrorPolicy.getName())) {
                    String policy = rootObject.getString(KnownKeys.UncaughtErrorPolicy.getName());
                    if ("report".equals(policy) || "throw".equals(policy)) {
                        values[KnownKeys.UncaughtErrorPolicy.ordinal()] = policy;
                    } else {
                        Log.w("JS", String.format("Unknown uncaughtErrorPolicy \"%s\" - expected \"report\" or \"throw\". The default \"report\" will be used.", policy));
                    }
                }
                if (rootObject.has(AndroidKey)) {
                    JSONObject androidObject = rootObject.getJSONObject(AndroidKey);
                    // First, and never throwing: a malformed key further down
                    // ends the whole read.
                    if (androidObject.has(ModuleFetchConcurrencyKey)) {
                        readModuleFetchConcurrency(androidObject.opt(ModuleFetchConcurrencyKey));
                    }
                    if (androidObject.has(HeapGrowthKey)) {
                        readHeapGrowth(androidObject.opt(HeapGrowthKey));
                    }
                    if (androidObject.has(KnownKeys.V8FlagsKey.getName())) {
                        values[KnownKeys.V8FlagsKey.ordinal()] = androidObject.getString(KnownKeys.V8FlagsKey.getName());
                    }
                    if (androidObject.has(KnownKeys.CodeCacheKey.getName())) {
                        values[KnownKeys.CodeCacheKey.ordinal()] = androidObject.getBoolean(KnownKeys.CodeCacheKey.getName());
                    }
                    if (androidObject.has(KnownKeys.ProfilerOutputDirKey.getName())) {
                        values[KnownKeys.ProfilerOutputDirKey.ordinal()] = androidObject.getString(KnownKeys.ProfilerOutputDirKey.getName());
                    }
                    if (androidObject.has(KnownKeys.GcThrottleTime.getName())) {
                        values[KnownKeys.GcThrottleTime.ordinal()] = androidObject.getInt(KnownKeys.GcThrottleTime.getName());
                    }
                    if (androidObject.has(KnownKeys.MemoryCheckInterval.getName())) {
                        values[KnownKeys.MemoryCheckInterval.ordinal()] = androidObject.getInt(KnownKeys.MemoryCheckInterval.getName());
                    }
                    if (androidObject.has(KnownKeys.FreeMemoryRatio.getName())) {
                        values[KnownKeys.FreeMemoryRatio.ordinal()] = androidObject.getDouble(KnownKeys.FreeMemoryRatio.getName());
                    }
                    String markingMode = androidObject.optString("markingMode", "none");
                    if (!markingMode.equals("none")) {
                        Log.w("JS", String.format("markingMode \"%s\" is no longer supported; \"none\" is used.", markingMode));
                    }
                    if (androidObject.has(KnownKeys.HandleTimeZoneChanges.getName())) {
                        values[KnownKeys.HandleTimeZoneChanges.ordinal()] = androidObject.getBoolean(KnownKeys.HandleTimeZoneChanges.getName());
                    }
                    if (androidObject.has(KnownKeys.MaxLogcatObjectSize.getName())) {
                        values[KnownKeys.MaxLogcatObjectSize.ordinal()] = androidObject.getInt(KnownKeys.MaxLogcatObjectSize.getName());
                    }
                    if (androidObject.has(KnownKeys.ForceLog.getName())) {
                        values[KnownKeys.ForceLog.ordinal()] = androidObject.getBoolean(KnownKeys.ForceLog.getName());
                    }
                    if (androidObject.has(KnownKeys.EnableLineBreakpoins.getName())) {
                        values[KnownKeys.EnableLineBreakpoins.ordinal()] = androidObject.getBoolean(KnownKeys.EnableLineBreakpoins.getName());
                    }
                    if (androidObject.has(KnownKeys.EnableMultithreadedJavascript.getName())) {
                        values[KnownKeys.EnableMultithreadedJavascript.ordinal()] = androidObject.getBoolean(KnownKeys.EnableMultithreadedJavascript.getName());
                    }
                    if (androidObject.has(KnownKeys.InterfaceProxies.getName())) {
                        values[KnownKeys.InterfaceProxies.ordinal()] = androidObject.getBoolean(KnownKeys.InterfaceProxies.getName());
                    }
                    if (androidObject.has(KnownKeys.WarnRuntimeGeneratedClasses.getName())) {
                        values[KnownKeys.WarnRuntimeGeneratedClasses.ordinal()] = androidObject.getBoolean(KnownKeys.WarnRuntimeGeneratedClasses.getName());
                    }
                }
            }
        } catch (Exception e) {
            Log.w("JS", "Could not read the app config past a malformed value; the keys read after it keep their defaults: " + e);
            if (com.tns.Runtime.isDebuggable()) {
                e.printStackTrace();
            }
        }
    }

    private void readWrapperLifetime(Object config) {
        if (!(config instanceof JSONObject)) {
            Log.w("JS", "wrapperLifetime must be an object; using the defaults.");
            return;
        }
        JSONObject object = (JSONObject) config;
        Object mode = object.opt(KnownKeys.WrapperLifetimeMode.getName());
        if (mode != null) {
            if ("resurrecting".equals(mode) || "canary".equals(mode)) {
                values[KnownKeys.WrapperLifetimeMode.ordinal()] = mode;
            } else if ("rooted".equals(mode)) {
                Log.w("JS", "wrapperLifetime mode \"rooted\" reads native retain counts and is iOS-only; using \"resurrecting\".");
            } else {
                Log.w("JS", String.format("Unknown wrapperLifetime mode %s; using \"resurrecting\".", JSONObject.quote(String.valueOf(mode))));
            }
        }
        Object scope = object.opt(KnownKeys.WrapperLifetimeScope.getName());
        if (scope != null) {
            if ("extended".equals(scope) || "all".equals(scope)) {
                values[KnownKeys.WrapperLifetimeScope.ordinal()] = scope;
            } else {
                Log.w("JS", String.format("Unknown wrapperLifetime scope %s; using \"extended\".", JSONObject.quote(String.valueOf(scope))));
            }
        }
    }

    private void readHeapGrowth(Object config) {
        if (config instanceof Boolean) {
            heapGrowth = (Boolean) config;
            return;
        }
        if (!(config instanceof JSONObject)) {
            Log.w("JS", String.format("android.heapGrowth must be true, false or an object, not %s; heap growth stays enabled with the defaults.", JSONObject.quote(String.valueOf(config))));
            return;
        }
        JSONObject object = (JSONObject) config;
        heapGrowth = true;
        if (object.has("reserveFraction")) {
            Object value = object.opt("reserveFraction");
            double fraction = value instanceof Number ? ((Number) value).doubleValue() : Double.NaN;
            if (fraction >= 0 && fraction < 1) {
                heapGrowthReserveFraction = fraction;
            } else {
                Log.w("JS", String.format("android.heapGrowth.reserveFraction must be a number from 0 up to but not including 1, not %s; using %s.", JSONObject.quote(String.valueOf(value)), heapGrowthReserveFraction));
            }
        }
        if (object.has("maxOldGenerationSizeMb")) {
            Object value = object.opt("maxOldGenerationSizeMb");
            double megabytes = value instanceof Number ? ((Number) value).doubleValue() : Double.NaN;
            if (megabytes >= 0 && !Double.isInfinite(megabytes)) {
                heapGrowthMaxOldGenerationSizeMb = megabytes;
            } else {
                Log.w("JS", String.format("android.heapGrowth.maxOldGenerationSizeMb must be a non-negative number, not %s; the device decides the ceiling.", JSONObject.quote(String.valueOf(value))));
            }
        }
    }

    private void readModuleFetchConcurrency(Object config) {
        if (!(config instanceof JSONObject)) {
            Log.w("JS", "android.moduleFetchConcurrency must be an object like { \"loopback\": 6, \"remote\": 32 }; using the defaults.");
            return;
        }
        JSONObject object = (JSONObject) config;
        moduleFetchConcurrency[0] = readModuleFetchConcurrencyValue(object, "loopback");
        moduleFetchConcurrency[1] = readModuleFetchConcurrencyValue(object, "remote");
    }

    private static int readModuleFetchConcurrencyValue(JSONObject object, String key) {
        if (!object.has(key)) {
            return 0;
        }
        Object value = object.opt(key);
        long count = 0;
        if (value instanceof Integer || value instanceof Long) {
            count = ((Number) value).longValue();
        } else if (value instanceof Number) {
            double d = ((Number) value).doubleValue();
            if (d == Math.rint(d) && !Double.isInfinite(d)) {
                count = (long) d;
            }
        }
        if (count <= 0) {
            Log.w("JS", String.format("android.moduleFetchConcurrency.%s must be a positive integer, not %s; using the default.", key, JSONObject.quote(String.valueOf(value))));
            return 0;
        }
        if (count > MaxModuleFetchConcurrency) {
            Log.w("JS", String.format("android.moduleFetchConcurrency.%s is %d; using the maximum, %d.", key, count, MaxModuleFetchConcurrency));
            return MaxModuleFetchConcurrency;
        }
        return (int) count;
    }

    /** The top-level moduleHttpCache: false starts the HTTP module cache disabled. */
    public boolean getModuleHttpCache() {
        return moduleHttpCache;
    }

    /**
     * The top-level enforceImportAttributes: true rejects an import whose
     * attributes do not match the module (JSON without type: "json", type:
     * "json" on JavaScript, unsupported keys or types) instead of warning.
     */
    public boolean getEnforceImportAttributes() {
        return enforceImportAttributes;
    }

    /**
     * The top-level appSchemeOrigins: true reports files under the app root as
     * app:///<relative path> and fills import.meta.url, .filename and .dirname
     * from the file's real path. False keeps file://<absolute path> origins,
     * with import.meta.url the origin and no import.meta.filename.
     */
    public boolean getAppSchemeOrigins() {
        return appSchemeOrigins;
    }

    /** { loopback, remote }, each 0 when not configured. */
    public int[] getModuleFetchConcurrency() {
        return moduleFetchConcurrency.clone();
    }

    /**
     * android.heapGrowth: whether the main JS heap's limit may grow past V8's
     * default when the device has memory to spare. On unless set to false.
     */
    public boolean getHeapGrowth() {
        return heapGrowth;
    }

    /** android.heapGrowth.reserveFraction: the share of the memory budget never handed to the JS heap. */
    public double getHeapGrowthReserveFraction() {
        return heapGrowthReserveFraction;
    }

    /** android.heapGrowth.maxOldGenerationSizeMb: the highest the limit may grow to; 0 for no ceiling. */
    public double getHeapGrowthMaxOldGenerationSizeMb() {
        return heapGrowthMaxOldGenerationSizeMb;
    }

    public String getWrapperLifetimeMode() {
        return (String)values[KnownKeys.WrapperLifetimeMode.ordinal()];
    }

    public String getWrapperLifetimeScope() {
        return (String)values[KnownKeys.WrapperLifetimeScope.ordinal()];
    }

    public String getV8Flags() {
        return (String)values[KnownKeys.V8FlagsKey.ordinal()];
    }

    public boolean getCodeCache() {
        return (boolean)values[KnownKeys.CodeCacheKey.ordinal()];
    }

    public String getProfilerOutputDir() {
        return (String)values[KnownKeys.ProfilerOutputDirKey.ordinal()];
    }

    private static Object[] makeDefaultOptions() {
        Object[] result = new Object[KnownKeys.values().length];
        for (KnownKeys key: KnownKeys.values()) {
            result[key.ordinal()] = key.getDefaultValue();
        }
        return result;
    }

    public int getGcThrottleTime() {
        return (int)values[KnownKeys.GcThrottleTime.ordinal()];
    }

    public int getMemoryCheckInterval() {
        return (int)values[KnownKeys.MemoryCheckInterval.ordinal()];
    }

    public double getFreeMemoryRatio() {
        return (double)values[KnownKeys.FreeMemoryRatio.ordinal()];
    }

    public String getProfilingMode() {
        return (String)values[KnownKeys.Profiling.ordinal()];
    }


    public boolean handleTimeZoneChanges() {
        return (boolean)values[KnownKeys.HandleTimeZoneChanges.ordinal()];
    }

    public int getMaxLogcatObjectSize() {
        return (int)values[KnownKeys.MaxLogcatObjectSize.ordinal()];
    }

    public boolean getForceLog() {
        return (boolean)values[KnownKeys.ForceLog.ordinal()];
    }

    public boolean getLineBreakpointsEnabled() {
        return (boolean)values[KnownKeys.EnableLineBreakpoins.ordinal()];
    }

    public boolean getDiscardUncaughtJsExceptions() {
        return (boolean)values[KnownKeys.DiscardUncaughtJsExceptions.ordinal()];
    }

    public String getUncaughtErrorPolicy() {
        return (String)values[KnownKeys.UncaughtErrorPolicy.ordinal()];
    }

    public boolean getEnableMultithreadedJavascript() {
        return (boolean)values[KnownKeys.EnableMultithreadedJavascript.ordinal()];
    }

    /**
     * Implement an interface that has no class in the APK with a java.lang.reflect.Proxy
     * instead of generating, writing and loading a dex for it.
     */
    public boolean getInterfaceProxies() {
        return (boolean)values[KnownKeys.InterfaceProxies.ordinal()];
    }

    /**
     * In a debuggable app, log a warning for each class the runtime has to generate because
     * the APK has no usable prebuilt one. Off by default: a dev server that serves the app's
     * JavaScript leaves every class to be generated.
     */
    public boolean getWarnRuntimeGeneratedClasses() {
        return (boolean)values[KnownKeys.WarnRuntimeGeneratedClasses.ordinal()];
    }

    // Security conf
    
    /**
     * Returns true if remote ES modules are allowed in production.
     * Default: false
     */
    public boolean getAllowRemoteModules() {
        return allowRemoteModules;
    }
    
    /**
     * The raw security.remoteModuleAllowlist items, or null when the list is
     * not in force. An item that is not a string is a null slot.
     */
    public String[] getRemoteModuleAllowlistArray() {
        return remoteModuleAllowlist == null ? null : remoteModuleAllowlist.clone();
    }
}
