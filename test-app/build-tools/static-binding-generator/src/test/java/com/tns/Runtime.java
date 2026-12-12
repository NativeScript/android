package com.tns;

public class Runtime {
    public static boolean initialized;
    public static java.util.List<String> initInstanceCalls = new java.util.ArrayList<String>();

    public static boolean isInitialized() {
        return initialized;
    }
    public static void initInstance(Object instance) {
        initInstanceCalls.add(null);
    }
    public static void initInstance(Object instance, String constructorSignature, Object[] constructorArgs) {
        initInstanceCalls.add(constructorSignature);
    }
    public static Object callJSMethod(Object javaObject, String methodName, Class<?> retType, Object... args) {
        return null;
    }
    public static void passSuppressedExceptionToJs(Object instance, Throwable ex, String methodName) {}
    public void run() {}
}
