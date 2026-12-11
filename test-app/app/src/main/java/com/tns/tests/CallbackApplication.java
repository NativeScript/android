package com.tns.tests;

/** An Application whose constructor can call a method a subclass overrides. */
public class CallbackApplication extends android.app.Application {
    public CallbackApplication(boolean callBack) {
        super();
        if (callBack) {
            constructed();
        }
    }

    public CallbackApplication(double value) {
        super();
    }

    public void constructed() {
    }
}
