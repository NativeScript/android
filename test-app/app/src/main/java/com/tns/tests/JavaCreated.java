package com.tns.tests;

/** Instantiates a class from Java, for benchmarks of objects JS did not construct. */
public class JavaCreated {
    public static volatile Object created;

    public static Object newInstance(Class<?> clazz) throws Exception {
        return clazz.getDeclaredConstructor().newInstance();
    }

    /** As newInstance, from a later turn of this thread's looper, with no JS below it. */
    public static void newInstanceLater(final Class<?> clazz) {
        created = null;
        new android.os.Handler(android.os.Looper.myLooper()).post(new Runnable() {
            @Override
            public void run() {
                try {
                    created = newInstance(clazz);
                } catch (Exception e) {
                    created = e;
                }
            }
        });
    }
}
