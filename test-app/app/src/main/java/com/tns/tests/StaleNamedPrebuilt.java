package com.tns.tests;

/*
 * A prebuilt binding left from an earlier build of a NativeClass named
 * "com.tns.tests.StaleNamedPrebuilt" that extended StaleNamedPrebuiltMid; the script's
 * class now extends java.util.ArrayList directly. The script must name it with a computed
 * string, so the static binding generator does not prebuild a class of the same name.
 */
public class StaleNamedPrebuilt extends StaleNamedPrebuiltMid {
    public StaleNamedPrebuilt() {
        super();
        com.tns.Runtime.initInstance(this);
    }
}

class StaleNamedPrebuiltMid extends java.util.ArrayList<Object> {
}
