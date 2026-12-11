package com.tns.tests;

import java.lang.ref.WeakReference;

/** Records each instance weakly as its constructor runs. */
public class WeaklyTrackedBase {
    public static WeakReference<Object> last;

    public WeaklyTrackedBase() {
        last = new WeakReference<Object>(this);
    }
}
