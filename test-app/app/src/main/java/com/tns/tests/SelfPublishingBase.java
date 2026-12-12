package com.tns.tests;

/** Publishes each instance from its constructor, before a JS subclass's constructor runs. */
public class SelfPublishingBase {
    public static Object last;

    public SelfPublishingBase() {
        last = this;
    }

    public String describe() {
        return "base";
    }

    public static String describeLast() {
        return ((SelfPublishingBase) last).describe();
    }
}
