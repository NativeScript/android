package com.tns;

import android.app.ActivityManager;
import android.content.Context;

/**
 * Hands ActivityManager.MemoryInfo.threshold, the available memory at which
 * the system starts killing processes, to the JS heap's near-limit callback.
 * That callback runs inside a GC and cannot call into Java, and the binder
 * call behind getMemoryInfo costs about a millisecond, so it is read once, off
 * the startup path.
 */
final class LowMemoryThreshold {
    private LowMemoryThreshold() {
    }

    static void readInBackground(Context context) {
        final Context appContext = context.getApplicationContext() != null ? context.getApplicationContext() : context;
        Thread thread = new Thread(new Runnable() {
            @Override
            public void run() {
                setNative(read(appContext));
            }
        }, "ns-low-memory-threshold");
        thread.setDaemon(true);
        thread.start();
    }

    // 0 when it cannot be read; growth then measures against all available memory.
    private static long read(Context context) {
        try {
            ActivityManager activityManager = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
            if (activityManager == null) {
                return 0;
            }
            ActivityManager.MemoryInfo memoryInfo = new ActivityManager.MemoryInfo();
            activityManager.getMemoryInfo(memoryInfo);
            return memoryInfo.threshold;
        } catch (RuntimeException e) {
            return 0;
        }
    }

    private static native void setNative(long bytes);
}
