// Native subclasses written as ES classes (the ns:interop NativeClass contract).
// Plain JS: decorators are applied with the call form, NativeClass(options)(class ...).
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
            expect(nativeInit.signature).toBeNull();
            expect(nativeInit.args).toEqual([]);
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
