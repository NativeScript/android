package com.tns;

public class RuntimeHelper {
    public static Runtime initRuntime(Object context) {
        Runtime.initialized = true;
        return new Runtime();
    }
}
