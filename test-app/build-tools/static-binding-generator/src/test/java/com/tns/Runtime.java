package com.tns;

public class Runtime {
    public static void initInstance(Object instance) {}
    public static void initInstance(Object instance, String constructorSignature, Object[] constructorArgs) {}
    public static Object callJSMethod(Object javaObject, String methodName, Class<?> retType, Object... args) {
        return null;
    }
    public static void passSuppressedExceptionToJs(Object instance, Throwable ex, String methodName) {}
}
