package com.tns.tests;

/** Calls an overridable method from its constructor, before it sets its field. */
public class EarlyOverrideBase {
    public String field;

    public EarlyOverrideBase() {
        hook();
        field = "set";
    }

    public void hook() {
    }
}
