package com.tns.tests;

/** A base whose only constructor takes arguments, with a method Java calls. */
public class ArgsConstructedBase {
    public final String label;
    public final int count;

    public ArgsConstructedBase(String label, int count) {
        this.label = label;
        this.count = count;
    }

    public String describe() {
        return "base";
    }

    public static String describeFromJava(ArgsConstructedBase instance) {
        return instance.describe();
    }

    public static Object create(Class<?> clazz, String label, int count) throws Exception {
        return clazz.getConstructor(String.class, int.class).newInstance(label, count);
    }
}
