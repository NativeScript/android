package com.tns.tests;

/** Instantiates a class from Java, for benchmarks of objects JS did not construct. */
public class JavaCreated {
    public static volatile Object created;

    public static Object newInstance(Class<?> clazz) throws Exception {
        return clazz.getDeclaredConstructor().newInstance();
    }

    /**
     * As newInstance, on a thread with no runtime: a Service created there is initialized
     * later, as one created before the runtime starts.
     */
    public static Object newInstanceWithoutRuntime(final Class<?> clazz) throws Exception {
        final Object[] result = new Object[1];
        final Exception[] failure = new Exception[1];
        Thread thread = new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    result[0] = newInstance(clazz);
                } catch (Exception e) {
                    failure[0] = e;
                }
            }
        });
        thread.start();
        thread.join();
        if (failure[0] != null) {
            throw failure[0];
        }
        return result[0];
    }

    /** Creates a Service without a runtime and calls onCreate, once more if the first call throws. */
    public static Object newServiceRetryingOnCreate(Class<?> clazz) throws Exception {
        android.app.Service service = (android.app.Service) newInstanceWithoutRuntime(clazz);
        try {
            service.onCreate();
        } catch (RuntimeException e) {
            // The retry below is the case under test.
        }
        service.onCreate();
        return service;
    }

    /**
     * Creates a Service without a runtime and, as Android does, attaches its base context
     * before onCreate.
     */
    public static Object newServiceAttachedBeforeOnCreate(Class<?> clazz) throws Exception {
        android.app.Service service = (android.app.Service) newInstanceWithoutRuntime(clazz);
        java.lang.reflect.Method attach = android.content.ContextWrapper.class.getDeclaredMethod("attachBaseContext", android.content.Context.class);
        attach.setAccessible(true);
        attach.invoke(service, com.tns.NativeScriptApplication.getInstance());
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
