package com.tns.tests;

/** Instantiates a class from Java, for benchmarks of objects JS did not construct. */
public class JavaCreated {
    public static volatile Object created;

    public static Object newInstance(Class<?> clazz) throws Exception {
        return clazz.getDeclaredConstructor().newInstance();
    }

    /** Creates a Service and calls onCreate, once more if the first call throws. */
    public static Object newServiceRetryingOnCreate(Class<?> clazz) throws Exception {
        android.app.Service service = (android.app.Service) newInstance(clazz);
        try {
            service.onCreate();
        } catch (RuntimeException e) {
            // The retry below is the case under test.
        }
        service.onCreate();
        return service;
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
