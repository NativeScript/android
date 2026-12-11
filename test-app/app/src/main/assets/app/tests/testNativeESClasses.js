// Native subclasses written as ES classes (the ns:interop NativeClass contract).
// Plain JS: decorators are applied with the call form, NativeClass(options)(class ...).
const { raisesGlobalErrors } = require("../Infrastructure/Jasmine/globalErrorSpy");

describe("NativeClass ES classes", function () {
    var nsInterop = require("ns:interop");
    var NativeClass = nsInterop.NativeClass;
    var initializer = nsInterop.initializer;
    var ARGS = initializer.args;
    var NATIVE = initializer.native;

    function messageOf(fn) {
        try {
            fn();
        } catch (e) {
            return String(e && e.message);
        }
        return null;
    }

    describe("surface", function () {
        it("exports NativeClass and a frozen pair of initializer symbols", function () {
            expect(typeof NativeClass).toBe("function");
            expect(Object.isFrozen(initializer)).toBe(true);
            expect(Object.keys(initializer).sort()).toEqual(["args", "native"]);
            expect(typeof ARGS).toBe("symbol");
            expect(typeof NATIVE).toBe("symbol");
            expect(ARGS).not.toBe(NATIVE);
        });

        it("is the same object behind the globals", function () {
            expect(globalThis.NativeClass).toBe(NativeClass);
            expect(interop.initializer).toBe(initializer);
            expect(Object.getOwnPropertyDescriptor(globalThis, "NativeClass").enumerable).toBe(false);
        });

        it("returns the class from every call form", function () {
            class A {}
            class B {}
            class C {}
            expect(NativeClass(A)).toBe(A);
            expect(NativeClass()(B)).toBe(B);
            expect(NativeClass({ id: "x" })(C, { kind: "class" })).toBe(C);
        });

        it("rejects malformed options", function () {
            class Target {}
            expect(messageOf(function () { NativeClass(7); })).toContain("class or an options object");
            expect(messageOf(function () { NativeClass({ id: 1 })(Target); })).toContain("`id` must be a string");
            expect(messageOf(function () { NativeClass({ name: "" })(Target); })).toContain("`name` must be a non-empty string");
            expect(messageOf(function () { NativeClass({ interfaces: [] })(Target); }))
                .toContain("{ android: { interfaces } }");
            expect(messageOf(function () { NativeClass({ android: { interfaces: java.lang.Runnable } })(Target); }))
                .toContain("must be an array");
            expect(messageOf(function () { NativeClass()(42); })).toContain("decorates a class");
        });

        it("ignores options meant for other platforms", function () {
            class Target {}
            expect(NativeClass({ ios: { protocols: [] } })(Target)).toBe(Target);
        });
    });

    describe("construction from JS", function () {
        it("selects the Java constructor from a positional argument list", function () {
            var List = NativeClass()(class extends java.util.ArrayList {});
            var sized = new List({ [ARGS]: [5] });
            expect(sized.size()).toBe(0);

            var source = new java.util.ArrayList();
            source.add("a");
            source.add("b");
            var copied = new List({ [ARGS]: [source] });
            expect(copied.size()).toBe(2);
            expect(String(copied.get(1))).toBe("b");

            var empty = new List();
            expect(empty.size()).toBe(0);
        });

        it("runs the constructor body and field initializers", function () {
            var ran = [];
            var List = NativeClass()(class extends java.util.ArrayList {
                tag = "field";
                constructor(options) {
                    super(options);
                    ran.push(this.tag);
                    this.add("from-ctor");
                }
            });
            var list = new List();
            expect(ran).toEqual(["field"]);
            expect(list.size()).toBe(1);
            expect(list instanceof List).toBe(true);
            expect(list instanceof java.util.ArrayList).toBe(true);
        });

        it("receives no [native] when JS starts the construction", function () {
            var seen;
            var List = NativeClass()(class extends java.util.ArrayList {
                constructor(options) {
                    seen = options && options[NATIVE];
                    super(options);
                }
            });
            new List();
            expect(seen).toBeUndefined();
        });

        it("dispatches Java calls to overrides that reach the Java method through super", function () {
            var List = NativeClass()(class extends java.util.ArrayList {
                add(value) {
                    return super.add("<" + value + ">");
                }
            });
            var list = new List();
            list.add("js");
            java.util.Collections.addAll(list, ["java"]);
            expect(String(list.get(0))).toBe("<js>");
            expect(String(list.get(1))).toBe("<java>");
        });

        it("takes the Java constructor's arguments positionally, as the Java class does", function () {
            var List = NativeClass()(class extends java.util.ArrayList {});
            expect(new List(7).size()).toBe(0);

            var source = new java.util.ArrayList();
            source.add("a");
            var copied = new List(source);
            expect(copied.size()).toBe(1);
            expect(copied instanceof List).toBe(true);

            var Random = NativeClass()(class extends java.util.Random {});
            expect(new Random(long(42)).nextInt()).toBe(new java.util.Random(long(42)).nextInt());

            expect(messageOf(function () { new List({}, {}); })).not.toBeNull();
            expect(messageOf(function () { new List({ [ARGS]: 5 }); })).toContain("must be an array");
        });

        it("forwards positional arguments through an explicit constructor's super()", function () {
            var List = NativeClass()(class extends java.util.ArrayList {
                constructor(source) {
                    super(source);
                    this.add("ctor");
                }
            });
            var source = new java.util.ArrayList();
            source.add("a");
            expect(new List(source).size()).toBe(2);
        });

        it("rejects constructor arguments for an interface, positional or in the options", function () {
            var Task = NativeClass()(class extends java.lang.Runnable {
                run() {}
            });
            expect(messageOf(function () { new Task(1); })).toContain("an interface has no constructor");
            expect(messageOf(function () { new Task({ [ARGS]: [1] }); })).toContain("an interface has no constructor");
        });

        it("passes positional arguments past setters on Array.prototype", function () {
            var List = NativeClass()(class extends java.util.ArrayList {});
            var source = new java.util.ArrayList();
            source.add("a");
            var copied;
            Object.defineProperty(Array.prototype, 0, { configurable: true, set: function () {} });
            try {
                copied = new List(source);
            } finally {
                delete Array.prototype[0];
            }
            expect(copied instanceof List).toBe(true);
            expect(copied.size()).toBe(1);
        });

        it("takes the [initializer.args] the array held when reading began", function () {
            var List = NativeClass()(class extends java.util.ArrayList {});
            var args = [];
            Object.defineProperty(args, 0, {
                enumerable: true,
                configurable: true,
                get: function () {
                    if (args.length === 1) {
                        args.push("appended");
                    }
                    return 5;
                }
            });
            var list = new List({ [ARGS]: args });
            expect(list.size()).toBe(0);
        });

        it("gives an instance its class's prototype when new.target's prototype is not an object", function () {
            var List = NativeClass()(class extends java.util.ArrayList {});
            function Target() {}
            Object.setPrototypeOf(Target, List);
            Target.prototype = Object.create(List.prototype);
            var registered = Reflect.construct(List, [], Target);
            expect(registered instanceof Target).toBe(true);

            Target.prototype = 42;
            var instance = Reflect.construct(List, [], Target);
            expect(instance instanceof List).toBe(true);
            instance.add("x");
            expect(instance.size()).toBe(1);
        });
    });

    describe("options on a Java class", function () {
        it("constructs a Java class from [initializer.args]", function () {
            var source = new java.util.ArrayList();
            source.add("a");
            var copied = new java.util.ArrayList({ [ARGS]: [source] });
            expect(copied.size()).toBe(1);
            expect(copied instanceof java.util.ArrayList).toBe(true);
            expect(messageOf(function () { new java.util.ArrayList({}); })).not.toBeNull();
        });

        it("rejects a [native] passed to a Java class", function () {
            expect(messageOf(function () { new java.util.ArrayList({ [NATIVE]: {} }); }))
                .toContain("belongs to the construction Java started");
        });
    });

    describe("class hierarchy", function () {
        it("makes the Java class of a subclass extend its parent's generated class", function () {
            var Base = NativeClass()(class extends java.util.ArrayList {
                describe() {
                    return "base";
                }
            });
            var Derived = NativeClass()(class extends Base {
                describe() {
                    return "derived/" + super.describe();
                }
            });
            var instance = new Derived();
            expect(instance.describe()).toBe("derived/base");
            expect(instance.getClass().getSuperclass().equals(Base.class)).toBe(true);
            expect(java.util.ArrayList.class.isAssignableFrom(Derived.class)).toBe(true);
        });

        it("runs each constructor once per instance, whoever starts the construction", function () {
            var runs = [];
            var Base = NativeClass()(class extends java.util.ArrayList {
                constructor(options) {
                    super(options);
                    runs.push("base");
                }
            });
            var Derived = NativeClass()(class extends Base {
                constructor(options) {
                    super(options);
                    runs.push(options && options[NATIVE] ? "derived/java" : "derived/js");
                }
            });

            var fromJs = new Derived();
            expect(runs).toEqual(["base", "derived/js"]);

            runs.length = 0;
            var fromJava = Derived.class.newInstance();
            expect(runs).toEqual(["base", "derived/java"]);
            expect(fromJava instanceof Derived).toBe(true);
            expect(fromJs.getClass().equals(fromJava.getClass())).toBe(true);
        });

        it("initializes an instance once when Java calls an override only a subclass defines", function () {
            var runs = 0;
            var Base = NativeClass()(class extends java.util.ArrayList {
                constructor(options) {
                    super(options);
                    runs++;
                }
            });
            var Derived = NativeClass()(class extends Base {
                add(value) {
                    return super.add("<" + value + ">");
                }
            });

            var fromJs = new Derived();
            java.util.Collections.addAll(fromJs, ["js"]);
            expect(runs).toBe(1);
            expect(String(fromJs.get(0))).toBe("<js>");

            var fromJava = Derived.class.newInstance();
            java.util.Collections.addAll(fromJava, ["java"]);
            expect(runs).toBe(2);
            expect(String(fromJava.get(0))).toBe("<java>");
        });

        it("extends a class made with extend()", function () {
            var Legacy = java.util.ArrayList.extend({
                legacyMethod: function () {
                    return "legacy";
                }
            });
            var runs = 0;
            var Modern = NativeClass()(class extends Legacy {
                constructor(options) {
                    super(options);
                    runs++;
                }
            });
            var instance = new Modern();
            instance.add("one");
            expect(instance.size()).toBe(1);
            expect(instance.legacyMethod()).toBe("legacy");
            expect(Legacy.class.isAssignableFrom(instance.getClass())).toBe(true);
            expect(runs).toBe(1);

            var fromJava = Modern.class.newInstance();
            expect(runs).toBe(2);
            expect(fromJava instanceof Modern).toBe(true);
        });

        it("initializes an instance once when its constructor calls an override over a class made with extend()", function () {
            var Legacy = java.util.ArrayList.extend({});
            var runs = 0;
            var Modern = NativeClass()(class extends Legacy {
                constructor(options) {
                    super(options);
                    runs++;
                    java.util.Collections.addAll(this, ["x"]);
                }
                add(value) {
                    return super.add("<" + value + ">");
                }
            });

            var fromJava = Modern.class.newInstance();
            expect(runs).toBe(1);
            expect(fromJava.size()).toBe(1);
            expect(String(fromJava.get(0))).toBe("<x>");
        });

        it("initializes an instance once when a construction nested in its constructor calls its override", function () {
            var Legacy = java.util.ArrayList.extend({});
            var outer = null;
            var runs = 0;
            var Inner = NativeClass()(class extends java.util.ArrayList {
                constructor(options) {
                    super(options);
                    if (outer !== null) {
                        java.util.Collections.addAll(outer, ["x"]);
                    }
                }
            });
            var Outer = NativeClass()(class extends Legacy {
                constructor(options) {
                    super(options);
                    runs++;
                    outer = this;
                    try {
                        Inner.class.newInstance();
                    } finally {
                        outer = null;
                    }
                }
                add(value) {
                    return super.add("<" + value + ">");
                }
            });

            var fromJava = Outer.class.newInstance();
            expect(runs).toBe(1);
            expect(fromJava.size()).toBe(1);
            expect(String(fromJava.get(0))).toBe("<x>");
        });

        it("initializes an instance once when its constructor calls an override only it defines over another NativeClass", function () {
            var runs = 0;
            // Computed, so both classes are generated at runtime rather than prebuilt.
            var Base = NativeClass({ name: "com.tns.tests.esclasses." + "OverrideInCtorBase" })(class extends java.util.ArrayList {});
            var Derived = NativeClass({ name: "com.tns.tests.esclasses." + "OverrideInCtorDerived" })(class extends Base {
                constructor(options) {
                    super(options);
                    runs++;
                    java.util.Collections.addAll(this, ["x"]);
                }
                add(value) {
                    return super.add("<" + value + ">");
                }
            });

            var fromJava = Derived.class.newInstance();
            expect(runs).toBe(1);
            expect(fromJava.size()).toBe(1);
            expect(String(fromJava.get(0))).toBe("<x>");

            var fromJs = new Derived();
            expect(runs).toBe(2);
            expect(fromJs.size()).toBe(1);
        });

        it("registers a class once when the warning for its undecorated base reads it", function () {
            var reads = 0;
            class UndecoratedBase extends java.util.ArrayList {}
            var Child = NativeClass()(class Child extends UndecoratedBase {
                static get interfaces() {
                    if (reads++ > 0) {
                        throw new Error("interfaces read twice");
                    }
                    return undefined;
                }
            });
            var originalWarn = console.warn;
            console.warn = function () {
                try {
                    Child.class;
                } catch (e) {
                    // Child is being registered.
                }
            };
            var instance;
            try {
                instance = new Child();
            } finally {
                console.warn = originalWarn;
            }
            expect(instance instanceof Child).toBe(true);
            expect(reads).toBe(1);
        });

        it("runs the constructor when Java creates a class generated at runtime over a prebuilt Service", function () {
            var PrebuiltService = android.app.Service.extend("com.tns.tests.esclasses.PrebuiltService", {
                onBind: function () {
                    return null;
                }
            });
            var instances = [];
            // Computed, so the class is generated at runtime rather than prebuilt.
            var Modern = NativeClass({ name: "com.tns.tests.esclasses." + "RuntimeService" })(class extends PrebuiltService {
                constructor(options) {
                    super(options);
                    instances.push(this);
                }
            });
            expect(Modern.class.getSuperclass().getName()).toBe("com.tns.tests.esclasses.PrebuiltService");
            var fromJava = Modern.class.newInstance();
            expect(instances.length).toBe(1);
            expect(fromJava instanceof Modern).toBe(true);

            // As Android calls it, virtually: the prebuilt onCreate initializes the instance too.
            android.app.Service.class.getMethod("onCreate", []).invoke(fromJava, []);
            expect(instances.length).toBe(1);
            expect(java.util.Collections.singletonList(fromJava).get(0)).toBe(fromJava);
        });

        it("runs the constructor once over a Service class generated at runtime", function () {
            // Both computed, so both classes are generated at runtime rather than prebuilt.
            var RuntimeService = android.app.Service["extend"]({
                onBind: function () {
                    return null;
                }
            });
            var runs = 0;
            var Modern = NativeClass({ name: "com.tns.tests.esclasses." + "RuntimeServiceOverRuntime" })(class extends RuntimeService {
                constructor(options) {
                    super(options);
                    runs++;
                }
            });
            var fromJs = new Modern();
            expect(runs).toBe(1);
            var fromJava = Modern.class.newInstance();
            expect(runs).toBe(2);
            expect(fromJs instanceof Modern).toBe(true);
            expect(fromJava instanceof Modern).toBe(true);
        });

        it("constructs a prebuilt Service again on the onCreate after one whose constructor threw", raisesGlobalErrors(function (done) {
            var attempts = 0;
            var Retried = NativeClass({ name: "com.tns.tests.esclasses.RetriedService" })(class extends android.app.Service {
                constructor(options) {
                    if (++attempts === 1) {
                        throw new Error("first attempt");
                    }
                    super(options);
                }
                onBind() {
                    return null;
                }
            });
            var service = com.tns.tests.JavaCreated.newServiceRetryingOnCreate(Retried.class);
            expect(attempts).toBe(2);
            expect(service instanceof Retried).toBe(true);
            done();
        }));

        it("constructs a prebuilt Service at an override called before onCreate, and not again in onCreate", function () {
            var log = [];
            var nativeInit;
            var Attached = NativeClass({ name: "com.tns.tests.esclasses.AttachedService" })(class extends android.app.Service {
                constructor(options) {
                    super(options);
                    nativeInit = options && options[NATIVE];
                    log.push("ctor");
                }
                attachBaseContext(base) {
                    super.attachBaseContext(base);
                    log.push("attachBaseContext");
                }
                onCreate() {
                    super.onCreate();
                    log.push("onCreate");
                }
                onBind() {
                    return null;
                }
            });
            var service = com.tns.tests.JavaCreated.newServiceAttachedBeforeOnCreate(Attached.class);
            expect(log).toEqual(["ctor", "attachBaseContext", "onCreate"]);
            expect(nativeInit.signature).toBeNull();
            expect(nativeInit.args).toEqual([]);
            expect(service instanceof Attached).toBe(true);
            expect(service.getBaseContext()).not.toBeNull();
        });

        it("does not construct a prebuilt Service JS created again when Java calls its overrides", function () {
            var runs = 0;
            var binds = 0;
            var FromJs = NativeClass({ name: "com.tns.tests.esclasses.JsCreatedService" })(class extends android.app.Service {
                constructor(options) {
                    super(options);
                    runs++;
                }
                onBind() {
                    binds++;
                    return null;
                }
            });
            var service = new FromJs();
            android.app.Service.class.getMethod("onBind", [android.content.Intent.class]).invoke(service, [null]);
            expect(runs).toBe(1);
            expect(binds).toBe(1);
        });

        it("runs the constructor once for a prebuilt Service JS created, when Android then calls its onCreate", function () {
            var runs = 0;
            var bound;
            var Created = NativeClass({ name: "com.tns.tests.esclasses.JsCreatedServiceOnCreate" })(class extends android.app.Service {
                constructor(options) {
                    super(options);
                    runs++;
                }
                onBind() {
                    bound = this;
                    return null;
                }
            });
            var service = new Created();
            android.app.Service.class.getMethod("onCreate", []).invoke(service, []);
            android.app.Service.class.getMethod("onBind", [android.content.Intent.class]).invoke(service, [null]);
            expect(runs).toBe(1);
            expect(bound).toBe(service);
        });

        it("runs a prebuilt Service's constructor when Java creates it, with its constructor, and not again in onCreate", function () {
            var natives = [];
            var Created = NativeClass({ name: "com.tns.tests.esclasses.JavaCreatedService" })(class extends android.app.Service {
                constructor(...args) {
                    super(...args);
                    natives.push(args[0] && args[0][NATIVE]);
                    this.prop = "set";
                }
                onBind() {
                    return this.prop;
                }
            });
            var service = com.tns.tests.JavaCreated.newInstance(Created.class);
            expect(natives.length).toBe(1);
            expect(natives[0].signature).toBe("()V");
            expect(natives[0].args).toEqual([]);

            android.app.Service.class.getMethod("onCreate", []).invoke(service, []);
            expect(natives.length).toBe(1);
            expect(service instanceof Created).toBe(true);
            expect(service.prop).toBe("set");
        });

        it("runs a prebuilt Service's constructor once when JS constructs it by its Java name", function () {
            var natives = [];
            var bound;
            var ByName = NativeClass({ name: "com.tns.tests.esclasses.ServiceByJavaName" })(class extends android.app.Service {
                constructor(...args) {
                    super(...args);
                    natives.push(args[0] && args[0][NATIVE]);
                    this.prop = "set";
                }
                onBind() {
                    bound = this;
                    return null;
                }
            });
            var service = new com.tns.tests.esclasses.ServiceByJavaName();
            android.app.Service.class.getMethod("onCreate", []).invoke(service, []);
            android.app.Service.class.getMethod("onBind", [android.content.Intent.class]).invoke(service, [null]);
            expect(natives.length).toBe(1);
            expect(natives[0].signature).toBe("()V");
            expect(service instanceof ByName).toBe(true);
            expect(service.prop).toBe("set");
            expect(bound).toBe(service);
        });

        it("gives classes with the same members their own Java classes", function () {
            var First = NativeClass()(class extends java.util.ArrayList {
                constructor(options) {
                    super(options);
                    this.add("first");
                }
            });
            var Second = NativeClass()(class extends java.util.ArrayList {
                constructor(options) {
                    super(options);
                    this.add("second");
                }
            });
            expect(First.class.equals(Second.class)).toBe(false);
            expect(String(Second.class.newInstance().get(0))).toBe("second");
        });

        it("registers on first access to .class", function () {
            var List = NativeClass()(class extends java.util.ArrayList {});
            var cls = List.class;
            expect(cls).toBeDefined();
            expect(java.util.ArrayList.class.isAssignableFrom(cls)).toBe(true);
            expect(cls.equals(java.util.ArrayList.class)).toBe(false);
        });

        it("uses `name` as the Java class name", function () {
            var Named = NativeClass({ name: "com.tns.tests.esclasses.NamedList" })(
                class extends java.util.ArrayList {});
            expect(String(new Named().getClass().getName())).toBe("com.tns.tests.esclasses.NamedList");
        });

        it("requires `name` to be a fully qualified Java class name", function () {
            var Bad = NativeClass({ name: "NoPackage" })(class extends java.util.ArrayList {});
            expect(messageOf(function () { new Bad(); })).toContain("fully qualified Java class name");
        });

        it("rejects an init method, which Java reserves for extend()", function () {
            var WithInit = NativeClass()(class extends java.util.ArrayList {
                init() {}
            });
            expect(messageOf(function () { new WithInit(); })).toContain("init");
        });

        it("registers eagerly, and rejects an eager class that extends no Java type", function () {
            var Eager = NativeClass({ eager: true })(class extends java.util.ArrayList {});
            expect(java.util.ArrayList.class.isAssignableFrom(Eager.class)).toBe(true);
            expect(messageOf(function () { NativeClass({ eager: true })(class Plain {}); }))
                .toContain("does not extend a Java class or interface");
        });

        it("registers eagerly the class it decorated when an outer decorator replaces it", function () {
            // What a TC39 class decorator is handed: (value, context).
            var initializers = [];
            var context = {
                kind: "class",
                addInitializer: function (fn) {
                    initializers.push(fn);
                }
            };
            var interfaceReads = 0;
            class EagerOriginal extends java.util.ArrayList {
                static get interfaces() {
                    interfaceReads++;
                    return undefined;
                }
            }
            var decorated = NativeClass({ eager: true })(EagerOriginal, context);
            class EagerReplacement extends decorated {}

            var warnings = [];
            var originalWarn = console.warn;
            console.warn = function (message) {
                warnings.push(String(message));
            };
            try {
                initializers.forEach(function (fn) {
                    fn.call(EagerReplacement);
                });
            } finally {
                console.warn = originalWarn;
            }
            expect(initializers.length).toBe(1);
            expect(interfaceReads).toBe(1);
            expect(warnings.join("\n")).not.toContain('class "EagerReplacement"');
            expect(java.util.ArrayList.class.isAssignableFrom(EagerOriginal.class)).toBe(true);
            expect(interfaceReads).toBe(1);
        });

        it("serves instances Java creates of a compatible stale prebuilt class of its name", function () {
            var runs = 0;
            // Computed, so the static binding generator does not prebuild a class of this name.
            var Named = NativeClass({ name: "com.tns.tests." + "StaleNamedPrebuilt" })(class extends java.util.ArrayList {
                constructor(options) {
                    super(options);
                    runs++;
                }
                staleMarker() {
                    return "js";
                }
            });
            var own = new Named();
            expect(String(own.getClass().getName())).not.toBe("com.tns.tests.StaleNamedPrebuilt");

            var fromJava = com.tns.tests.StaleNamedPrebuilt.class.newInstance();
            expect(fromJava instanceof Named).toBe(true);
            expect(fromJava.staleMarker()).toBe("js");
            expect(runs).toBe(2);
        });

        it("rejects a use of the class from code that runs while it registers", function () {
            var nested = null;
            var instance;
            var Reentrant = NativeClass()(class Reentrant extends java.util.ArrayList {
                static get interfaces() {
                    if (nested === null) {
                        nested = messageOf(function () { return Reentrant.class; }) || "";
                        return [java.lang.Runnable];
                    }
                    return [];
                }
                run() {}
            });
            var originalWarn = console.warn;
            console.warn = function () {};
            try {
                instance = new Reentrant();
            } finally {
                console.warn = originalWarn;
            }
            expect(nested).toContain('class "Reentrant" was used by code that runs while it is being registered');
            expect(java.lang.Runnable.class.isAssignableFrom(instance.getClass())).toBe(true);
            expect(instance.getClass().equals(Reentrant.class)).toBe(true);
        });

        it("lets a warning handler use the class it warns about", function () {
            var seen = [];
            class WarnReentrant extends java.util.ArrayList {}
            var originalWarn = console.warn;
            console.warn = function () {
                seen.push(String(WarnReentrant.class.getName()));
            };
            var instance;
            try {
                instance = new WarnReentrant();
            } finally {
                console.warn = originalWarn;
            }
            expect(seen.length).toBe(1);
            expect(seen[0]).toBe(String(instance.getClass().getName()));
        });
    });

    describe("interfaces", function () {
        it("implements a Java interface", function () {
            var calls = 0;
            var Task = NativeClass()(class extends java.lang.Runnable {
                run() {
                    calls++;
                }
            });
            var task = new Task();
            new java.lang.Thread(task).run();
            expect(calls).toBe(1);
        });

        it("adds android.interfaces to a class", function () {
            var ran = false;
            var RunnableList = NativeClass({ android: { interfaces: [java.lang.Runnable] } })(
                class extends java.util.ArrayList {
                    run() {
                        ran = true;
                    }
                });
            var instance = new RunnableList();
            expect(java.lang.Runnable.class.isAssignableFrom(instance.getClass())).toBe(true);
            new java.lang.Thread(instance).run();
            expect(ran).toBe(true);
        });

        function warningsWhile(fn) {
            var warnings = [];
            var originalWarn = console.warn;
            console.warn = function (message) {
                warnings.push(String(message));
            };
            try {
                fn();
            } finally {
                console.warn = originalWarn;
            }
            return warnings.join("\n");
        }

        it("still reads a static interfaces, with a deprecation warning", function () {
            var instance;
            var warnings = warningsWhile(function () {
                instance = new (NativeClass()(class StaticInterfaces extends java.util.ArrayList {
                    static interfaces = [java.lang.Runnable];
                    run() {}
                }))();
            });
            expect(java.lang.Runnable.class.isAssignableFrom(instance.getClass())).toBe(true);
            expect(warnings).toContain('class "StaticInterfaces" declares its interfaces as a static interfaces, which is deprecated');
        });

        it("still reads @Interfaces, with a deprecation warning", function () {
            var instance;
            var warnings = warningsWhile(function () {
                class PrototypeInterfaces extends java.util.ArrayList {
                    run() {}
                }
                Interfaces([java.lang.Runnable])(PrototypeInterfaces);
                instance = new (NativeClass()(PrototypeInterfaces))();
            });
            expect(java.lang.Runnable.class.isAssignableFrom(instance.getClass())).toBe(true);
            expect(warnings).toContain('class "PrototypeInterfaces" declares its interfaces as an interfaces on its prototype');
        });

        it("ignores a static interfaces when android.interfaces is set", function () {
            var instance;
            var warnings = warningsWhile(function () {
                instance = new (NativeClass({ android: { interfaces: [java.lang.Runnable] } })(class BothInterfaces extends java.util.ArrayList {
                    static interfaces = [java.util.concurrent.Callable];
                    run() {}
                    call() {}
                }))();
            });
            expect(java.lang.Runnable.class.isAssignableFrom(instance.getClass())).toBe(true);
            expect(java.util.concurrent.Callable.class.isAssignableFrom(instance.getClass())).toBe(false);
            expect(warnings).toContain('class "BothInterfaces" has a static interfaces, which is ignored');
        });

        it("never reads a legacy interfaces that android.interfaces overrides", function () {
            var reads = 0;
            var instance;
            var warnings = warningsWhile(function () {
                instance = new (NativeClass({ android: { interfaces: [] } })(class GetterInterfaces extends java.util.ArrayList {
                    static get interfaces() {
                        reads++;
                        throw new Error("read");
                    }
                }))();
            });
            expect(reads).toBe(0);
            expect(instance.size()).toBe(0);
            expect(warnings).toContain('class "GetterInterfaces" has a static interfaces, which is ignored');
        });

        it("keeps a copy of android.interfaces that the caller's array cannot hand out", function () {
            var captured;
            var interfaces = [java.lang.Runnable];
            interfaces.constructor = {};
            interfaces.constructor[Symbol.species] = function () {
                return (captured = []);
            };
            var RunnableList = NativeClass({ android: { interfaces: interfaces } })(class extends java.util.ArrayList {
                run() {}
            });
            expect(captured).toBeUndefined();
            if (captured) {
                captured.length = 0;
            }
            expect(java.lang.Runnable.class.isAssignableFrom(new RunnableList().getClass())).toBe(true);
        });

        it("reads android.interfaces element by element, whatever Symbol.isConcatSpreadable says", function () {
            var interfaces = [java.lang.Runnable];
            interfaces[Symbol.isConcatSpreadable] = false;
            var RunnableList = NativeClass({ android: { interfaces: interfaces } })(class extends java.util.ArrayList {
                run() {}
            });
            expect(java.lang.Runnable.class.isAssignableFrom(new RunnableList().getClass())).toBe(true);
        });

        it("reads the length of android.interfaces once", function () {
            var coercions = 0;
            var length = {
                valueOf: function () {
                    return coercions++ === 0 ? 2 : 0;
                }
            };
            var interfaces = new Proxy([java.lang.Runnable, java.util.concurrent.Callable], {
                get: function (target, key) {
                    return key === "length" ? length : target[key];
                }
            });
            var Both = NativeClass({ android: { interfaces: interfaces } })(class extends java.util.ArrayList {
                run() {}
                call() {
                    return null;
                }
            });
            var javaClass = new Both().getClass();
            expect(coercions).toBe(1);
            expect(java.lang.Runnable.class.isAssignableFrom(javaClass)).toBe(true);
            expect(java.util.concurrent.Callable.class.isAssignableFrom(javaClass)).toBe(true);
        });

        it("keeps android.interfaces though Array.prototype has an index setter while it is read", function () {
            var RunnableList;
            Object.defineProperty(Array.prototype, 0, {
                configurable: true,
                get: function () {
                    return undefined;
                },
                set: function () {}
            });
            try {
                RunnableList = NativeClass({ android: { interfaces: [java.lang.Runnable] } })(class extends java.util.ArrayList {
                    run() {}
                });
            } finally {
                delete Array.prototype[0];
            }
            expect(java.lang.Runnable.class.isAssignableFrom(new RunnableList().getClass())).toBe(true);
        });

        it("reads each option once", function () {
            var reads = 0;
            var options = {
                get name() {
                    return reads++ === 0 ? "com.tns.tests.esclasses." + "NameReadOnce" : 42;
                }
            };
            var Named = NativeClass(options)(class extends java.util.ArrayList {});
            expect(String(Named.class.getName())).toBe("com.tns.tests.esclasses.NameReadOnce");
            expect(reads).toBe(1);
        });

        it("reads the legacy interfaces the array held when reading began", function () {
            var growing = [];
            Object.defineProperty(growing, 0, {
                enumerable: true,
                configurable: true,
                get: function () {
                    if (growing.length === 1) {
                        growing.push(java.util.concurrent.Callable);
                    }
                    return java.lang.Runnable;
                }
            });
            var instance;
            warningsWhile(function () {
                instance = new (NativeClass()(class GrowingInterfaces extends java.util.ArrayList {
                    static interfaces = growing;
                    run() {}
                    call() {}
                }))();
            });
            expect(java.lang.Runnable.class.isAssignableFrom(instance.getClass())).toBe(true);
            expect(java.util.concurrent.Callable.class.isAssignableFrom(instance.getClass())).toBe(false);
        });
    });

    describe("construction from Java", function () {
        it("runs the constructor with a frozen [native]", function () {
            var seen = [];
            var List = NativeClass()(class extends java.util.ArrayList {
                constructor(options) {
                    super(options);
                    seen.push(options);
                    this.add("ctor");
                }
            });
            var instance = List.class.newInstance();
            expect(seen.length).toBe(1);
            var nativeInit = seen[0][NATIVE];
            expect(Object.isFrozen(nativeInit)).toBe(true);
            expect(nativeInit.signature).toBe("()V");
            expect(nativeInit.args).toEqual([]);
            expect(seen[0][ARGS]).toBe(nativeInit.args);
            expect(instance.size()).toBe(1);
            expect(instance instanceof List).toBe(true);
        });

        it("binds a super() without options to the construction Java started", function () {
            var List = NativeClass()(class extends java.util.ArrayList {
                constructor() {
                    super();
                    this.add("bare");
                }
            });
            var instance = List.class.newInstance();
            expect(instance.size()).toBe(1);
        });

        function warningsDuring(fn) {
            var warnings = [];
            var originalWarn = console.warn;
            console.warn = function (message) {
                warnings.push(String(message));
            };
            try {
                fn();
            } finally {
                console.warn = originalWarn;
            }
            return warnings.filter(function (w) {
                return w.indexOf("received constructor arguments, which are ignored") !== -1;
            });
        }

        it("ignores constructor arguments once Java has run a constructor, warning once per class", function () {
            var Positional = NativeClass()(class Positional extends java.util.ArrayList {
                constructor(options) {
                    super(10);
                    this.add("ctor");
                }
            });
            var Selected = NativeClass()(class Selected extends java.util.ArrayList {
                constructor(options) {
                    super({ [NATIVE]: options[NATIVE], [ARGS]: [10] });
                }
            });
            var instances = [];
            var warnings = warningsDuring(function () {
                instances.push(Positional.class.newInstance(), Positional.class.newInstance(), Selected.class.newInstance());
            });
            expect(instances[0].size()).toBe(1);
            expect(instances[1] instanceof Positional).toBe(true);
            expect(instances[2] instanceof Selected).toBe(true);
            expect(warnings.length).toBe(2);
            expect(warnings.join("\n")).toContain('super(...) in Positional');
            expect(warnings.join("\n")).toContain('super(...) in Selected');
        });

        it("compares every argument Java constructed with, though the selection shrinks as it is read", function () {
            var Shrinking = NativeClass()(class Shrinking extends java.lang.Exception {
                constructor(options) {
                    var selection = [undefined, null];
                    Object.defineProperty(selection, 0, {
                        configurable: true,
                        get: function () {
                            selection.length = 1;
                            return "message";
                        }
                    });
                    super({ [NATIVE]: options[NATIVE], [ARGS]: selection });
                }
            });
            var ctor = Shrinking.class.getConstructor([java.lang.String.class, java.lang.Throwable.class]);
            var warnings = warningsDuring(function () {
                ctor.newInstance(["message", null]);
            });
            expect(warnings.length).toBe(1);
        });

        it("links the instance Java created before the ignored-arguments warning runs", function () {
            var inner = null;
            var Positional = NativeClass()(class extends java.util.ArrayList {
                constructor(options) {
                    super(10);
                }
            });
            var originalWarn = console.warn;
            console.warn = function () {
                if (inner === null) {
                    inner = new Positional();
                }
            };
            var instance;
            try {
                instance = Positional.class.newInstance();
            } finally {
                console.warn = originalWarn;
            }
            expect(instance instanceof Positional).toBe(true);
            expect(inner instanceof Positional).toBe(true);
            expect(instance).not.toBe(inner);
            instance.add("outer");
            expect(instance.size()).toBe(1);
            expect(inner.size()).toBe(0);
        });

        it("takes the arguments Java constructed with without a warning", function () {
            var List = NativeClass()(class extends java.util.ArrayList {
                constructor(options) {
                    super(...options[ARGS]);
                }
            });
            var instance;
            var warnings = warningsDuring(function () {
                instance = List.class.newInstance();
            });
            expect(instance instanceof List).toBe(true);
            expect(warnings).toEqual([]);
        });

        it("passes the Java constructor that ran and its arguments", function () {
            var seen = [];
            var Reader = NativeClass()(class extends java.io.StringReader {
                constructor(options) {
                    super(...options[ARGS]);
                    seen.push(options);
                }
            });
            var instance;
            var warnings = warningsDuring(function () {
                instance = Reader.class.getConstructor([java.lang.String.class]).newInstance(["xyz"]);
            });
            expect(seen.length).toBe(1);
            var nativeInit = seen[0][NATIVE];
            expect(nativeInit.signature).toBe("(Ljava/lang/String;)V");
            expect(nativeInit.args).toEqual(["xyz"]);
            expect(Object.isFrozen(nativeInit.args)).toBe(true);
            expect(seen[0][ARGS]).toBe(nativeInit.args);
            expect(warnings).toEqual([]);
            expect(instance instanceof Reader).toBe(true);
            expect(instance.read()).toBe("x".charCodeAt(0));
        });

        it("passes the Java constructor that ran to a class generated at runtime", function () {
            var seen = [];
            // Computed, so the class is generated at runtime rather than prebuilt.
            var Reader = NativeClass({ name: "com.tns.tests.esclasses." + "RuntimeReader" })(class extends java.io.StringReader {
                constructor(options) {
                    super(options);
                    seen.push(options[NATIVE]);
                }
            });
            var instance = Reader.class.getConstructor([java.lang.String.class]).newInstance(["xyz"]);
            expect(seen.length).toBe(1);
            expect(seen[0].signature).toBe("(Ljava/lang/String;)V");
            expect(seen[0].args).toEqual(["xyz"]);
            expect(instance.read()).toBe("x".charCodeAt(0));

            var List = NativeClass({ name: "com.tns.tests.esclasses." + "RuntimeList" })(class extends java.util.ArrayList {
                constructor(options) {
                    super(options);
                    seen.push(options[NATIVE]);
                }
            });
            List.class.newInstance();
            expect(seen[1].signature).toBe("()V");
            expect(seen[1].args).toEqual([]);
        });

        it("passes a constructor argument that a class generated at runtime holds past register v255", function () {
            var seen = [];
            // Computed, so the class is generated at runtime rather than prebuilt.
            var Wide = NativeClass({ name: "com.tns.tests.esclasses." + "WideConstructor" })(class extends com.tns.tests.WideConstructorBase {
                constructor(options) {
                    super(options);
                    seen.push(options[NATIVE].args);
                }
            });
            var instance = com.tns.tests.WideConstructorBase.create(Wide.class, "last");
            expect(seen.length).toBe(1);
            expect(seen[0].length).toBe(127);
            expect(seen[0][125]).toBe(125);
            expect(seen[0][126]).toBe("last");
            expect(String(instance.last)).toBe("last");
        });

        it("runs the constructor at the base constructor's first call into an override, before the base sets its fields", function () {
            var log = [];
            var nativeInit;
            // Computed, so the class is generated at runtime rather than prebuilt.
            var Early = NativeClass({ name: "com.tns.tests.esclasses." + "EarlyOverride" })(class extends com.tns.tests.EarlyOverrideBase {
                constructor(options) {
                    super(options);
                    nativeInit = options && options[NATIVE];
                    log.push("ctor:" + this.field);
                }
                hook() {
                    log.push("hook:" + this.field);
                }
            });

            var fromJava = Early.class.newInstance();
            expect(log).toEqual(["ctor:null", "hook:null"]);
            expect(fromJava.field).toBe("set");
            expect(nativeInit.signature).toBeNull();
            expect(nativeInit.args).toEqual([]);

            log.length = 0;
            var fromJs = new Early();
            expect(log).toEqual(["hook:null", "ctor:set"]);
            expect(fromJs.field).toBe("set");
        });

        it("runs a prebuilt class's constructor at the base constructor's first call into an override", function () {
            var log = [];
            var nativeInit;
            var PrebuiltEarly = NativeClass({ name: "com.tns.tests.esclasses.PrebuiltEarlyOverride" })(
                class extends com.tns.tests.EarlyOverrideBase {
                    constructor(options) {
                        super(options);
                        nativeInit = options && options[NATIVE];
                        log.push("ctor:" + this.field);
                    }
                    hook() {
                        log.push("hook:" + this.field);
                    }
                });

            var fromJava = PrebuiltEarly.class.newInstance();
            expect(log).toEqual(["ctor:null", "hook:null"]);
            expect(fromJava.field).toBe("set");
            expect(fromJava instanceof PrebuiltEarly).toBe(true);
            expect(nativeInit.signature).toBeNull();
            expect(nativeInit.args).toEqual([]);

            log.length = 0;
            var fromJs = new PrebuiltEarly();
            expect(log).toEqual(["hook:null", "ctor:set"]);
            expect(fromJs.field).toBe("set");
        });

        it("runs a prebuilt extend's override that its Java base constructor calls, before init", function () {
            var log = [];
            var Legacy = com.tns.tests.EarlyOverrideBase.extend("com.tns.tests.esclasses.PrebuiltEarlyExtend", {
                init: function () {
                    log.push("init:" + this.field);
                },
                hook: function () {
                    log.push("hook:" + this.field);
                }
            });

            var fromJava = Legacy.class.newInstance();
            expect(log).toEqual(["hook:null", "init:set"]);
            expect(fromJava.field).toBe("set");

            log.length = 0;
            var fromJs = new Legacy();
            expect(log).toEqual(["hook:null", "init:set"]);
            expect(fromJs.field).toBe("set");
        });

        describe("constructed through any path", function () {
            function expectConstructedOnce(instance, Class, natives) {
                expect(natives.length).toBe(1);
                expect(instance instanceof Class).toBe(true);
                expect(instance.prop).toBe("set");
                expect(String(com.tns.tests.ArgsConstructedBase.describeFromJava(instance))).toBe("js:set:a:2");
            }

            it("by new on the class", function () {
                var natives = [];
                var ByNew = NativeClass({ name: "com.tns.tests.esclasses.ArgsByNew" })(class extends com.tns.tests.ArgsConstructedBase {
                    constructor(...args) {
                        super(...args);
                        natives.push(args[0] && args[0][NATIVE]);
                        this.prop = "set";
                    }
                    describe() {
                        return "js:" + this.prop + ":" + this.label + ":" + this.count;
                    }
                });
                var instance = new ByNew("a", 2);
                expectConstructedOnce(instance, ByNew, natives);
                expect(natives[0]).toBeUndefined();
            });

            it("by Java", function () {
                var natives = [];
                var ByJava = NativeClass({ name: "com.tns.tests.esclasses.ArgsByJava" })(class extends com.tns.tests.ArgsConstructedBase {
                    constructor(...args) {
                        super(...args);
                        natives.push(args[0] && args[0][NATIVE]);
                        this.prop = "set";
                    }
                    describe() {
                        return "js:" + this.prop + ":" + this.label + ":" + this.count;
                    }
                });
                var instance = com.tns.tests.ArgsConstructedBase.create(ByJava.class, "a", 2);
                expectConstructedOnce(instance, ByJava, natives);
                expect(natives[0].signature).toBe("(Ljava/lang/String;I)V");
                expect(natives[0].args).toEqual(["a", 2]);
            });

            it("by new on its Java name, with the Java constructor JS picked", function () {
                var natives = [];
                var ByName = NativeClass({ name: "com.tns.tests.esclasses.ArgsByJavaName" })(class extends com.tns.tests.ArgsConstructedBase {
                    constructor(...args) {
                        super(...args);
                        natives.push(args[0] && args[0][NATIVE]);
                        this.prop = "set";
                    }
                    describe() {
                        return "js:" + this.prop + ":" + this.label + ":" + this.count;
                    }
                });
                var first = new com.tns.tests.esclasses.ArgsByJavaName("a", 2);
                expectConstructedOnce(first, ByName, natives);
                expect(natives[0].signature).toBe("(Ljava/lang/String;I)V");
                expect(natives[0].args).toEqual(["a", 2]);

                // Registered by the first construction, the Java name is the class itself.
                expect(com.tns.tests.esclasses.ArgsByJavaName).toBe(ByName);
                natives.length = 0;
                var second = new com.tns.tests.esclasses.ArgsByJavaName("a", 2);
                expectConstructedOnce(second, ByName, natives);
                expect(natives[0]).toBeUndefined();
                expect(second).not.toBe(first);
            });

            it("by new on its Java name for an Application, with the values its Java constructor received", function () {
                var natives = [];
                // Read before the class registers: the Java class, not the class itself.
                var ByJavaName = com.tns.tests.esclasses.DoubleArgApplication;
                var DoubleArgApplication = NativeClass({ name: "com.tns.tests.esclasses.DoubleArgApplication" })(class extends com.tns.tests.CallbackApplication {
                    constructor(...args) {
                        super(...args);
                        natives.push(args[0] && args[0][NATIVE]);
                    }
                });
                DoubleArgApplication.class;
                var instance = new ByJavaName(0.1);
                expect(instance instanceof DoubleArgApplication).toBe(true);
                expect(natives.length).toBe(1);
                expect(natives[0].signature).toBe("(D)V");
                expect(natives[0].args).toEqual([0.1]);
            });

            it("by new on its Java name for an Application, inside the construction of another instance of its class", function () {
                var log = [];
                var inner = null;
                // Read before the class registers: the Java class, not the class itself.
                var ByJavaName = com.tns.tests.esclasses.NestedApplication;
                var NestedApplication = NativeClass({ name: "com.tns.tests.esclasses.NestedApplication" })(class extends com.tns.tests.CallbackApplication {
                    constructor(...args) {
                        super(...args);
                        var native = args[0] && args[0][NATIVE];
                        log.push(native ? native.signature + ":" + JSON.stringify(native.args) : "js");
                        this.prop = "set";
                    }
                    constructed() {
                        inner = new ByJavaName(false);
                    }
                });
                var outer = new NestedApplication(true);
                expect(log).toEqual(["(Z)V:[false]", "js"]);
                expect(inner).not.toBe(outer);
                expect(inner instanceof NestedApplication).toBe(true);
                expect(outer instanceof NestedApplication).toBe(true);
                expect(inner.prop).toBe("set");
                expect(outer.prop).toBe("set");
            });

            it("as the class its Java name names, for a nested path", function () {
                var nsNative = require("ns:native");
                var inner = {};
                var Outer = NativeClass({ name: "com.tns.tests.nested.PathOuter" })(class extends java.lang.Object {
                    static Inner = inner;
                });
                Outer.class;
                expect(com.tns.tests.nested.PathOuter).toBe(Outer);
                expect(nsNative.resolve("ns:native/android/com.tns.tests.nested/PathOuter.Inner")).toBe(inner);
            });

            it("as the class its Java name names, once registered", function () {
                var Named = NativeClass({ name: "com.tns.tests.esclasses.PackageMemberNamed" })(class extends com.tns.tests.ArgsConstructedBase {});
                Named.class;
                expect(com.tns.tests.esclasses.PackageMemberNamed).toBe(Named);
            });

            it("as the class its Java name names, when its package is first read after it registered", function () {
                var Unread = NativeClass({ name: "com.tns.tests.esclasses.unread.PackageMemberUnread" })(class extends java.lang.Object {});
                Unread.class;
                expect(com.tns.tests.esclasses.unread.PackageMemberUnread).toBe(Unread);
            });

            it("as the class its Java name names, once a lazy class registers, for instances Java hands back", function () {
                var runs = 0;
                var Lazy = NativeClass({ name: "com.tns.tests.esclasses.PackageMemberLazy" })(class extends java.lang.Object {
                    constructor(...args) {
                        super(...args);
                        runs++;
                        this.prop = "set";
                    }
                });
                var before = com.tns.tests.esclasses.PackageMemberLazy;
                expect(before).not.toBe(Lazy);

                var javaClass = java.lang.Class.forName("com.tns.tests.esclasses.PackageMemberLazy", true, com.tns.Runtime.class.getClassLoader());
                var fromJava = javaClass.newInstance();
                expect(runs).toBe(1);
                expect(com.tns.tests.esclasses.PackageMemberLazy).toBe(Lazy);
                expect(fromJava instanceof com.tns.tests.esclasses.PackageMemberLazy).toBe(true);

                var list = new java.util.ArrayList();
                list.add(fromJava);
                list.add(new java.lang.Object());
                var compared = [];
                java.util.Collections.sort(list, new java.util.Comparator({
                    compare: function (a, b) {
                        compared.push(a instanceof Lazy ? a : b);
                        return 0;
                    }
                }));
                expect(compared.length).toBeGreaterThan(0);
                expect(compared[0]).toBe(fromJava);
                expect(compared[0] instanceof com.tns.tests.esclasses.PackageMemberLazy).toBe(true);
                expect(list.get(list.indexOf(fromJava))).toBe(fromJava);
                expect(fromJava.prop).toBe("set");
                expect(runs).toBe(1);
            });
        });

        it("registers a named class on the first instance Java creates, before JS uses it", function () {
            var runs = 0;
            var LazyNamed = NativeClass({ name: "com.tns.tests.esclasses.LazyNamed" })(class LazyNamed extends java.util.ArrayList {
                constructor(options) {
                    super(options);
                    runs++;
                }
            });
            var javaClass = java.lang.Class.forName("com.tns.tests.esclasses.LazyNamed", true, com.tns.Runtime.class.getClassLoader());
            var instance = javaClass.newInstance();
            expect(runs).toBe(1);
            expect(instance instanceof LazyNamed).toBe(true);
            expect(LazyNamed.class.equals(javaClass)).toBe(true);
        });

        it("reports a constructor that finishes without super() for an instance Java created", raisesGlobalErrors(function (done) {
            var Skipping = NativeClass()(class extends java.util.ArrayList {
                constructor(options) {
                    if (options && options[NATIVE]) {
                        return {};
                    }
                    super(options);
                }
            });
            var reported = null;
            function onError(e) {
                if (String(e.error && e.error.message).indexOf("without calling super") !== -1) {
                    reported = e.error;
                }
            }
            global.addEventListener("error", onError);
            var JavaCreated = com.tns.tests.JavaCreated;
            JavaCreated.newInstanceLater(Skipping.class);
            var turns = 0;
            (function poll() {
                if (JavaCreated.created === null && turns++ < 50) {
                    setTimeout(poll, 10);
                    return;
                }
                global.removeEventListener("error", onError);
                var created = JavaCreated.created;
                JavaCreated.created = null;
                expect(reported).not.toBeNull();
                expect(created instanceof Skipping).toBe(true);
                expect(created.size()).toBe(0);
                done();
            })();
        }));

        it("throws a TypeError for JS that reaches an instance Java creates before its constructor calls super()", function () {
            var Base = com.tns.tests.SelfPublishingBase;
            Base.last = null;
            var caught = [];
            function readLast(where) {
                try {
                    Base.last;
                } catch (e) {
                    caught.push(where + ": " + (e instanceof TypeError) + " " + e.message);
                }
            }
            var Early = NativeClass({ name: "com.tns.tests.esclasses.EarlyRead" })(class extends com.tns.tests.SelfPublishingBase {
                static get interfaces() {
                    readLast("registration");
                    return [];
                }
                constructor(options) {
                    if (options && options[NATIVE]) {
                        readLast("constructor");
                    }
                    super(options);
                    this.prop = "set";
                }
            });
            var javaClass = java.lang.Class.forName("com.tns.tests.esclasses.EarlyRead", true, com.tns.Runtime.class.getClassLoader());
            var instance = javaClass.newInstance();
            var message = "true The JavaScript object of com.tns.tests.esclasses.EarlyRead is not available until its constructor calls super()";
            expect(caught).toEqual(["registration: " + message, "constructor: " + message]);
            expect(Base.last).toBe(instance);
            expect(instance instanceof Early).toBe(true);
            expect(instance.prop).toBe("set");
        });

        it("gives an error listener the instance, with its class's methods, when the constructor Java started does not complete", raisesGlobalErrors(function (done) {
            var Base = com.tns.tests.SelfPublishingBase;
            var mode;
            var Failing = NativeClass()(class extends com.tns.tests.SelfPublishingBase {
                constructor(options) {
                    if (options && options[NATIVE]) {
                        if (mode === "throw") {
                            throw new Error("incomplete construction: threw");
                        }
                        return {};
                    }
                    super(options);
                }
                describe() {
                    return "js:" + (this.prop || "none");
                }
            });
            var seen = [];
            function onError(e) {
                var message = String(e.error && e.error.message);
                if (message.indexOf("incomplete construction") === -1 && message.indexOf("without calling super") === -1) {
                    return;
                }
                var instance = Base.last;
                seen.push({ instance: instance, isInstance: instance instanceof Failing, described: String(Base.describeLast()) });
            }
            global.addEventListener("error", onError);
            var JavaCreated = com.tns.tests.JavaCreated;
            var created = [];
            function createLater(nextMode, then) {
                mode = nextMode;
                JavaCreated.newInstanceLater(Failing.class);
                var turns = 0;
                (function poll() {
                    if (JavaCreated.created === null && turns++ < 50) {
                        setTimeout(poll, 10);
                        return;
                    }
                    created.push(JavaCreated.created);
                    JavaCreated.created = null;
                    then();
                })();
            }
            createLater("throw", function () {
                createLater("return", function () {
                    global.removeEventListener("error", onError);
                    expect(seen.length).toBe(2);
                    seen.forEach(function (entry, i) {
                        expect(entry.isInstance).toBe(true);
                        expect(entry.described).toBe("js:none");
                        expect(entry.instance).toBe(created[i]);
                    });
                    done();
                });
            });
        }));

        it("warns, naming the class Java gets, when Java creates a class that two classes share by name", function () {
            var name = "com.tns.tests.esclasses." + "SharedByName";
            var runs = [];
            var First = NativeClass({ name: name })(class FirstSharing extends java.util.ArrayList {
                constructor(options) {
                    super(options);
                    runs.push("first");
                }
            });
            var Second = NativeClass({ name: name })(class SecondSharing extends java.util.ArrayList {
                constructor(options) {
                    super(options);
                    runs.push("second");
                }
            });
            expect(First.class.equals(Second.class)).toBe(true);
            Second.class.newInstance();
            Second.class.newInstance();
            expect(runs).toEqual(["first", "first"]);
            expect(com.tns.tests.LogcatUtil.countJsWarnings(name, '"FirstSharing"')).toBe(1);
        });

        it("releases the instance Java created when its constructor throws before super() to JS", function () {
            var Throwing = NativeClass()(class extends com.tns.tests.WeaklyTrackedBase {
                constructor(options) {
                    if (options && options[NATIVE]) {
                        throw new Error("before super");
                    }
                    super(options);
                }
            });
            expect(messageOf(function () { Throwing.class.newInstance(); })).toContain("before super");
            var ref = com.tns.tests.WeaklyTrackedBase.last;
            com.tns.tests.WeaklyTrackedBase.last = null;
            for (var i = 0; i < 3; i++) {
                java.lang.Runtime.getRuntime().gc();
                java.lang.System.runFinalization();
            }
            expect(ref.get()).toBe(null);
        });

        it("passes the options on over a base with a no-argument constructor, wherever the construction starts", function () {
            var Holder = NativeClass()(class extends java.util.ArrayList {
                owner = null;
                constructor(options) {
                    super(options);
                    if (!options[NATIVE]) {
                        this.owner = options.owner;
                    }
                }
            });
            var fromJs = new Holder({ owner: "js" });
            expect(fromJs.owner).toBe("js");
            expect(fromJs.size()).toBe(0);
            var fromJava = Holder.class.newInstance();
            expect(fromJava instanceof Holder).toBe(true);
            expect(fromJava.owner).toBeNull();
        });

        it("calls super positionally from JS over a base without a no-argument constructor", function () {
            var Reader = NativeClass()(class extends java.io.StringReader {
                label = null;
                constructor(options) {
                    if (options[NATIVE]) {
                        super(options);
                    } else {
                        super(options.text);
                        this.label = options.label;
                    }
                }
            });
            var fromJs = new Reader({ text: "abc", label: "js" });
            expect(fromJs.read()).toBe("a".charCodeAt(0));
            expect(fromJs.label).toBe("js");

            var fromJava = Reader.class.getConstructor([java.lang.String.class]).newInstance(["xyz"]);
            expect(fromJava instanceof Reader).toBe(true);
            expect(fromJava.read()).toBe("x".charCodeAt(0));
            expect(fromJava.label).toBeNull();
        });

        it("binds a constructor that only forwards its argument, as a positional one would be", function () {
            var List = NativeClass()(class extends java.util.ArrayList {
                constructor(source) {
                    super(source);
                    this.add("ctor");
                }
            });
            var instance = List.class.newInstance();
            expect(instance.size()).toBe(1);
        });

        it("refuses a [native] passed on to a different construction", function () {
            var leaked;
            var Source = NativeClass()(class extends java.util.ArrayList {
                constructor(options) {
                    leaked = options[NATIVE];
                    super(options);
                }
            });
            var Other = NativeClass()(class extends java.util.ArrayList {});
            Source.class.newInstance();
            expect(messageOf(function () { new Other({ [NATIVE]: leaked }); }))
                .toContain("belongs to the construction Java started");
        });
    });

    describe("static binding generator", function () {
        function generatedAtRuntime(cls) {
            var lines = com.tns.DexFactory.getRuntimeGeneratedClasses();
            for (var i = 0; i < lines.length; i++) {
                if (String(lines[i]).split(" ")[2] === String(cls.getName())) {
                    return true;
                }
            }
            return false;
        }

        it("prebuilds a decorated class under the name the runtime looks it up by", function () {
            var Prebuilt = NativeClass()(class extends java.util.ArrayList {
                prebuiltMarker() {
                    return 1;
                }
            });
            var instance = new Prebuilt();
            expect(instance.prebuiltMarker()).toBe(1);
            expect(generatedAtRuntime(instance.getClass())).toBe(false);
        });

        it("prebuilds a named class", function () {
            var Named = NativeClass({ name: "com.tns.tests.esclasses.PrebuiltNamed" })(class extends java.util.ArrayList {
                namedMarker() {
                    return 2;
                }
            });
            var instance = new Named();
            expect(String(instance.getClass().getName())).toBe("com.tns.tests.esclasses.PrebuiltNamed");
            expect(generatedAtRuntime(instance.getClass())).toBe(false);
        });

        // With -PuseContentBindings the class asks for a name of its content, which no
        // prebuilt class of other content answers.
        var contentKeyed = (function () {
            try {
                java.lang.Class.forName("com.tns.gen.ContentKeyedBindings", false, com.tns.Runtime.class.getClassLoader());
                return true;
            } catch (e) {
                return false;
            }
        }());

        function withoutWarnings(fn) {
            var originalWarn = console.warn;
            console.warn = function () {};
            try {
                return fn();
            } finally {
                console.warn = originalWarn;
            }
        }

        function expectRejectedPrebuilt(instance, prebuiltName, reason) {
            var name = String(instance.getClass().getName());
            expect(generatedAtRuntime(instance.getClass())).toBe(true);
            expect(name).toMatch(/_runtime$/);
            expect(com.tns.tests.LogcatUtil.countJsWarnings(prebuiltName, reason)).toBe(1);
        }

        function declaresMethod(cls, name) {
            var methods = cls.getDeclaredMethods();
            for (var i = 0; i < methods.length; i++) {
                if (String(methods[i].getName()) === name) {
                    return true;
                }
            }
            return false;
        }

        it("generates a class in place of a prebuilt one that overrides a method the class lost before it registered", function () {
            var RemovedMethod = NativeClass()(class RemovedMethod extends java.util.ArrayList {
                toString() {
                    return "removed";
                }
                removedMethodMarker() {}
            });
            delete RemovedMethod.prototype.toString;
            var instance = new RemovedMethod();

            expect(declaresMethod(instance.getClass(), "toString")).toBe(false);
            if (!contentKeyed) {
                var name = String(instance.getClass().getName());
                expectRejectedPrebuilt(instance, "com.tns.gen." + name.replace(/_runtime$/, ""), "overrides toString, which its JavaScript class does not define");
            }
        });

        it("generates a class in place of a prebuilt one that overrides a method its base implements for an interface", function () {
            var RemovedClear = NativeClass()(class RemovedClear extends java.util.ArrayList {
                clear() {}
                removedClearMarker() {}
            });
            delete RemovedClear.prototype.clear;
            var instance = new RemovedClear();

            expect(declaresMethod(instance.getClass(), "clear")).toBe(false);
            if (!contentKeyed) {
                var name = String(instance.getClass().getName());
                expectRejectedPrebuilt(instance, "com.tns.gen." + name.replace(/_runtime$/, ""), "overrides clear, which its JavaScript class does not define");
            }
        });

        it("generates a class in place of a prebuilt one that implements an interface the class dropped before it registered", function () {
            var ExtraInterface = NativeClass()(class ExtraInterface extends java.util.ArrayList {
                static interfaces = [java.lang.Runnable];
                run() {}
            });
            ExtraInterface.interfaces.length = 0;
            var instance = withoutWarnings(function () {
                return new ExtraInterface();
            });

            expect(java.lang.Runnable.class.isAssignableFrom(instance.getClass())).toBe(false);
            if (!contentKeyed) {
                var name = String(instance.getClass().getName());
                expectRejectedPrebuilt(instance, "com.tns.gen." + name.replace(/_runtime$/, ""), "implements java.lang.Runnable, which its JavaScript class does not list");
            }
        });

        it("prebuilds a class whose interfaces spread lists the file defines", function () {
            const FIRST = [java.lang.Runnable, java.io.Closeable];
            const SECOND = [java.io.Closeable, java.io.Flushable];
            var SpreadInterfaces = NativeClass({ android: { interfaces: [...FIRST, ...SECOND] } })(class extends java.lang.Object {
                run() {}
                close() {}
                flush() {}
                spreadInterfacesMarker() {}
            });
            var instance = new SpreadInterfaces();

            expect(generatedAtRuntime(instance.getClass())).toBe(false);
            expect(java.lang.Runnable.class.isAssignableFrom(instance.getClass())).toBe(true);
            expect(java.io.Closeable.class.isAssignableFrom(instance.getClass())).toBe(true);
            expect(java.io.Flushable.class.isAssignableFrom(instance.getClass())).toBe(true);
        });

        it("does not prebuild a class under a name the file changes in its options", function () {
            const writtenOptions = { name: "com.tns.tests.esclasses.WrittenOptionsFirst" };
            writtenOptions.name = "com.tns.tests.esclasses.WrittenOptionsSecond";
            var Second = NativeClass(writtenOptions)(class extends java.lang.Object {
                toString() {
                    return "second";
                }
            });
            var First = NativeClass({ name: ["com", "tns", "tests", "esclasses", "WrittenOptionsFirst"].join(".") })(class extends java.lang.Object {
                hashCode() {
                    return 42;
                }
            });
            var first = new First();
            var second = new Second();

            expect(String(first.getClass().getName())).toBe("com.tns.tests.esclasses.WrittenOptionsFirst");
            expect(declaresMethod(first.getClass(), "hashCode")).toBe(true);
            expect(java.util.Objects.hashCode(first)).toBe(42);
            expect(String(second.getClass().getName())).toBe("com.tns.tests.esclasses.WrittenOptionsSecond");
            expect(String(java.lang.String.valueOf(second))).toBe("second");
        });

        it("keeps a named prebuilt class that implements an interface the class dropped before it registered, and warns", function () {
            var NamedExtra = NativeClass({ name: "com.tns.tests.esclasses.NamedExtraInterface" })(class extends java.util.ArrayList {
                static interfaces = [java.lang.Runnable];
                run() {}
            });
            NamedExtra.interfaces.length = 0;
            var instance = withoutWarnings(function () {
                return new NamedExtra();
            });

            expect(String(instance.getClass().getName())).toBe("com.tns.tests.esclasses.NamedExtraInterface");
            expect(NamedExtra.class.equals(instance.getClass())).toBe(true);
            expect(java.lang.Runnable.class.isAssignableFrom(instance.getClass())).toBe(true);
            expect(generatedAtRuntime(instance.getClass())).toBe(false);
            expect(com.tns.tests.LogcatUtil.countJsWarnings("com.tns.tests.esclasses.NamedExtraInterface",
                "implements java.lang.Runnable, which its JavaScript class does not list")).toBe(1);
        });
    });

    describe("missing decorator", function () {
        it("warns once per undecorated class at registration", function () {
            var warnings = [];
            var originalWarn = console.warn;
            console.warn = function (message) {
                warnings.push(String(message));
            };
            try {
                class UndecoratedBase extends java.util.ArrayList {}
                var DecoratedMiddle = NativeClass()(class DecoratedMiddle extends UndecoratedBase {});
                class UndecoratedLeaf extends DecoratedMiddle {}
                new UndecoratedLeaf();
                new UndecoratedLeaf();
                new UndecoratedBase();
            } finally {
                console.warn = originalWarn;
            }
            var mine = warnings.filter(function (w) {
                return w.indexOf("is not decorated with NativeClass") !== -1;
            });
            expect(mine.length).toBe(2);
            expect(mine.join("\n")).toContain('class "UndecoratedBase"');
            expect(mine.join("\n")).toContain('class "UndecoratedLeaf"');
        });
    });
});
