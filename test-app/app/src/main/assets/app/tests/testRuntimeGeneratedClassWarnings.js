describe("Runtime-generated class warnings", function () {
    var LogcatUtil = com.tns.tests.LogcatUtil;
    var ext = "ex" + "tend";
    // The suite's package.json turns them on; the test app is debuggable.
    var warns = !!require("../package.json").android.warnRuntimeGeneratedClasses;

    function notPrebuiltWarnings(className) {
        return LogcatUtil.countJsWarnings("The class " + className + " (", ") was not prebuilt by the static binding generator");
    }

    function reportEntriesFor(loadedName) {
        var lines = com.tns.DexFactory.getRuntimeGeneratedClasses();
        var result = [];
        for (var i = 0; i < lines.length; i++) {
            var fields = String(lines[i]).split(" ");
            if (fields[2] === loadedName) {
                result.push({ source: fields[0], kind: fields[1], loaded: fields[2], requested: fields[3] });
            }
        }
        return result;
    }

    it("name a class generated at runtime, its base and its call site", function () {
        // A computed member hides the extend from the static binding generator, and a member
        // no other extend has keeps a content-keyed name from matching a prebuilt class.
        var Generated = java.lang.Object[ext]({
            toString: function () {
                return "warned";
            },
            warnedRuntimeClassMarker: true
        });
        var instance = new Generated();
        expect(instance.toString()).toBe("warned");

        var name = String(instance.getClass().getName());
        expect(reportEntriesFor(name).length).toBe(1);
        expect(notPrebuiltWarnings(name)).toBe(warns ? 1 : 0);
        expect(LogcatUtil.countJsWarnings("The class " + name + " (extends java.lang.Object)", "testRuntimeGeneratedClassWarnings.js:")).toBe(warns ? 1 : 0);
    });

    it("name the interface a class generated at runtime implements", function () {
        if (android.os.Build.VERSION.SDK_INT < 24) {
            return;
        }
        // Reached through an alias, so no class of the interface is prebuilt, and implemented
        // by no other code of the app.
        var IntUnaryOperator = java.util.function["IntUnary" + "Operator"];
        var instance = new IntUnaryOperator({
            applyAsInt: function (value) {
                return value + 1;
            }
        });
        expect(instance.applyAsInt(1)).toBe(2);

        var name = String(instance.getClass().getName());
        // A java.lang.reflect.Proxy class (the interfaceProxies option) is not generated.
        var expected = warns && !java.lang.reflect.Proxy.isProxyClass(instance.getClass()) ? 1 : 0;
        expect(LogcatUtil.countJsWarnings("The class " + name + " (implements java.util.function.IntUnaryOperator)", "was not prebuilt")).toBe(expected);
    });

    it("say nothing about a class loaded from the APK", function () {
        var Prebuilt = java.lang.Object.extend({
            toString: function () {
                return "not warned";
            }
        });
        var instance = new Prebuilt();
        expect(instance.toString()).toBe("not warned");

        var name = String(instance.getClass().getName());
        expect(reportEntriesFor(name)).toEqual([]);
        expect(notPrebuiltWarnings(name)).toBe(0);
    });
});

describe("Named prebuilt classes", function () {
    var LogcatUtil = com.tns.tests.LogcatUtil;
    var realJava = java;

    // Reflection makes Java, not JS, call the implementation.
    function callFromJava(instance, methodName) {
        return instance.getClass().getMethod(methodName, []).invoke(instance, []);
    }

    function prebuiltClass(name) {
        return java.lang.Class.forName(name, false, com.tns.Runtime.class.getClassLoader());
    }

    function requestedAs(loadedName) {
        var lines = com.tns.DexFactory.getRuntimeGeneratedClasses();
        for (var i = 0; i < lines.length; i++) {
            var fields = String(lines[i]).split(" ");
            if (fields[2] === loadedName) {
                return fields[3];
            }
        }
        return null;
    }

    // The static binding generator reads `java.lang.Thread` at the call site as the global
    // class; at runtime `java` is the parameter, so the script extends another class under
    // the same name.
    function extendThreadNamed(java) {
        return java.lang.Thread.extend("com.tns.tests.extras.NamedBaseMismatch", {
            toString: function () {
                return "named base mismatch";
            }
        });
    }

    function extendRunnableNamed(java) {
        return java.lang.Runnable.extend("com.tns.tests.extras.NamedInterfaceMismatch", {
            run: function () {},
            call: function () {
                return "named interface mismatch";
            }
        });
    }

    it("generate a class in place of a prebuilt one with another base", function () {
        var className = "com.tns.tests.extras.NamedBaseMismatch";
        expect(String(prebuiltClass(className).getSuperclass().getName())).toBe("java.lang.Thread");

        var Named = extendThreadNamed({ lang: { Thread: realJava.lang.Object } });
        var instance = new Named();

        var loaded = String(instance.getClass().getName());
        expect(loaded).toBe(className + "_runtime");
        expect(String(instance.getClass().getSuperclass().getName())).toBe("java.lang.Object");
        expect(String(callFromJava(instance, "toString"))).toBe("named base mismatch");
        expect(requestedAs(loaded)).toBe(className);
        expect(LogcatUtil.countJsWarnings("The prebuilt class " + className + " ", "extends java.lang.Thread, not java.lang.Object")).toBe(1);

        // Android creates a component by the name the script gave it, so it gets the prebuilt
        // class, which still runs the JavaScript implementation.
        var created = prebuiltClass(className).newInstance();
        expect(String(created.getClass().getName())).toBe(className);
        expect(String(callFromJava(created, "toString"))).toBe("named base mismatch");
    });

    it("generate a class in place of a prebuilt one of another interface", function () {
        var className = "com.tns.tests.extras.NamedInterfaceMismatch";
        expect(java.lang.Runnable.class.isAssignableFrom(prebuiltClass(className))).toBe(true);

        var Named = extendRunnableNamed({ lang: { Runnable: realJava.util.concurrent.Callable } });
        var instance = new Named();

        var loaded = String(instance.getClass().getName());
        expect(loaded).toBe(className + "_runtime");
        expect(java.util.concurrent.Callable.class.isInstance(instance)).toBe(true);
        expect(String(callFromJava(instance, "call"))).toBe("named interface mismatch");
        expect(requestedAs(loaded)).toBe(className);
        expect(LogcatUtil.countJsWarnings("The prebuilt class " + className + " ", "does not implement java.util.concurrent.Callable")).toBe(1);

        // Not a Callable, the prebuilt class cannot take the JavaScript implementation.
        expect(function () {
            prebuiltClass(className).newInstance();
        }).toThrowError(/Failed to create JavaScript extend wrapper for class/);
    });
});
