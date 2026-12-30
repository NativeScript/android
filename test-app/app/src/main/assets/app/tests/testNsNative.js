// ns:native and the ns:native/android/<package> namespaces. The surface is
// documented in docs/ns-builtin-modules.md.

var VIEW = "ns:native/android/android.view";
var COMPANIONS = "ns:native/android/com.tns.tests.kotlin.companions";

function outcome(fn) {
    try {
        fn();
        return "ok";
    } catch (error) {
        return error && error.constructor ? error.constructor.name : String(error);
    }
}

describe("ns:native", function () {
    var nsNative = require("ns:native");

    it("exposes exactly the declared surface", function () {
        expect(Object.keys(nsNative).sort()).toEqual(["namespace", "resolve", "tryResolve"]);
        expect(Object.isFrozen(nsNative)).toBe(true);
        expect(require("ns:native")).toBe(nsNative);
    });

    it("returns one object per namespace", function () {
        var ns = nsNative.namespace(VIEW);
        expect(nsNative.namespace(VIEW)).toBe(ns);
        expect(nsNative.namespace("ns:native/android/android.widget")).not.toBe(ns);
        expect(require(VIEW)).toBe(ns);
    });

    it("hands out the global class and interface objects", function () {
        var ns = nsNative.namespace(VIEW);
        expect(ns.View).toBe(android.view.View);
        expect(ns.ViewGroup).toBe(android.view.ViewGroup);
        expect(ns.Gravity).toBe(android.view.Gravity);
        expect(nsNative.namespace("ns:native/android/java.lang").Runnable).toBe(java.lang.Runnable);
        expect(nsNative.namespace("ns:native/android/java.util").ArrayList).toBe(java.util.ArrayList);
        expect(nsNative.namespace("ns:native/android/android").R).toBe(android.R);
        expect(nsNative.namespace("ns:native/android/com.tns.tests").MyTestBaseClass1)
            .toBe(com.tns.tests.MyTestBaseClass1);
        var list = new (nsNative.namespace("ns:native/android/java.util").ArrayList)();
        list.add("a");
        expect(list.size()).toBe(1);
    });

    it("exports Kotlin classes of the package next to Java ones", function () {
        var ns = nsNative.namespace(COMPANIONS);
        expect(ns.KotlinClassWithCompanion).toBe(com.tns.tests.kotlin.companions.KotlinClassWithCompanion);
        expect(ns.KotlinClassWithCompanion.Companion.getStringFromCompanion()).toBe("testCompanion");
        expect(ns["KotlinClassWithCompanion$Companion"]).toBeUndefined();
        expect("KotlinClassWithCompanion$Companion" in ns).toBe(false);
    });

    it("exports only the classes the package itself declares", function () {
        var root = nsNative.namespace("ns:native/android/android");
        expect(root.view).toBeUndefined();
        expect("view" in root).toBe(false);
        var view = nsNative.namespace(VIEW);
        expect(view.OnClickListener).toBeUndefined();
        expect(view["View$OnClickListener"]).toBeUndefined();
        expect(view["View.OnClickListener"]).toBeUndefined();
        expect(view.TextView).toBeUndefined();
        expect(view.NoSuchClass).toBeUndefined();
        expect("NoSuchClass" in view).toBe(false);
        expect(nsNative.namespace("ns:native/android/java").lang).toBeUndefined();
    });

    it("never exports a type only reflection knows", function () {
        var iterator = new java.util.ArrayList().iterator();
        expect(iterator.hasNext()).toBe(false);
        expect(nsNative.tryResolve("ns:native/android/java.util/ArrayList.Itr")).toBeUndefined();
        expect(nsNative.namespace("ns:native/android/java.util").Itr).toBeUndefined();
    });

    it("resolves nothing in a package the metadata lacks", function () {
        ["ns:native/android/com.nosuch.pkg", "ns:native/android/android.view.View",
            "ns:native/android/android..view", "ns:native/android/android$view"].forEach(function (specifier) {
            var ns = nsNative.namespace(specifier);
            expect(nsNative.namespace(specifier)).toBe(ns);
            expect(ns.View).toBeUndefined();
            expect("View" in ns).toBe(false);
        });
    });

    it("memoizes classes as read-only, hidden own properties", function () {
        var ns = nsNative.namespace("ns:native/android/android.widget");
        var value = ns.LinearLayout;
        var descriptor = Object.getOwnPropertyDescriptor(ns, "LinearLayout");
        expect(descriptor.value).toBe(value);
        expect(descriptor.writable).toBe(false);
        expect(descriptor.enumerable).toBe(false);
        expect(descriptor.configurable).toBe(false);
        expect(Object.keys(ns)).toEqual([]);
        expect(Object.getOwnPropertyNames(ns)).toContain("LinearLayout");
    });

    it("reports presence through in", function () {
        var ns = nsNative.namespace("ns:native/android/android.widget");
        expect("Button" in ns).toBe(true);
        expect("CheckBox" in ns).toBe(true);
        expect("NoSuchWidget" in ns).toBe(false);
    });

    it("rejects writes", function () {
        "use strict";
        var ns = nsNative.namespace(VIEW);
        expect(ns.View).toBe(android.view.View);
        expect({
            assignBound: outcome(function () { ns.View = 1; }),
            assignNew: outcome(function () { ns.somethingNew = 1; }),
            defineNew: outcome(function () { Object.defineProperty(ns, "somethingNew", { value: 1 }); }),
            reflectDefineNew: Reflect.defineProperty(ns, "somethingNew", { value: 1 }),
            deleteBound: outcome(function () { delete ns.View; }),
            freeze: outcome(function () { Object.freeze(ns); }),
            preventExtensions: outcome(function () { Object.preventExtensions(ns); }),
        }).toEqual({
            assignBound: "TypeError",
            assignNew: "TypeError",
            defineNew: "TypeError",
            reflectDefineNew: false,
            deleteBound: "TypeError",
            freeze: "TypeError",
            preventExtensions: "TypeError",
        });
        expect(ns.View).toBe(android.view.View);
        expect("somethingNew" in ns).toBe(false);
    });

    it("never lets a write shadow a member nothing has read yet", function () {
        var ns = nsNative.namespace("ns:native/android/android.text");
        expect(outcome(function () {
            "use strict";
            ns.TextUtils = 1;
        })).toBe("TypeError");
        expect(outcome(function () { ns.Html = 1; })).toBe("ok");
        expect(outcome(function () {
            Object.defineProperty(ns, "Layout", { value: 1 });
        })).toBe("TypeError");
        expect(ns.TextUtils).toBe(android.text.TextUtils);
        expect(ns.Html).toBe(android.text.Html);
        expect(ns.Layout).toBe(android.text.Layout);
    });

    it("rejects deleting a member nothing has read yet", function () {
        var ns = nsNative.namespace("ns:native/android/android.graphics");
        expect(outcome(function () {
            "use strict";
            delete ns.Bitmap;
        })).toBe("TypeError");
        expect(delete ns.Canvas).toBe(false);
        expect(Reflect.deleteProperty(ns, "Paint")).toBe(false);
        expect(delete ns.NoSuchClass).toBe(true);
        expect(ns.Bitmap).toBe(android.graphics.Bitmap);
        expect(ns.Canvas).toBe(android.graphics.Canvas);
        expect(ns.Paint).toBe(android.graphics.Paint);
    });

    it("rejects index writes", function () {
        var ns = nsNative.namespace(VIEW);
        expect(outcome(function () {
            "use strict";
            ns[0] = 1;
        })).toBe("TypeError");
        expect(outcome(function () { ns[1] = 1; })).toBe("ok");
        expect(outcome(function () { Object.defineProperty(ns, "2", { value: 1 }); })).toBe("TypeError");
        expect(Reflect.defineProperty(ns, 3, { value: 1 })).toBe(false);
        expect(ns[0]).toBeUndefined();
        expect(ns[1]).toBeUndefined();
        expect(0 in ns).toBe(false);
        expect(Object.getOwnPropertyNames(ns).filter(function (key) { return /^\d+$/.test(key); })).toEqual([]);
    });

    it("keeps its prototype", function () {
        var ns = nsNative.namespace("ns:native/android/android.graphics");
        expect(Object.getPrototypeOf(ns)).toBe(Object.prototype);
        expect(outcome(function () { Object.setPrototypeOf(ns, { Rect: 1 }); })).toBe("TypeError");
        expect(Reflect.setPrototypeOf(ns, null)).toBe(false);
        expect(ns.Rect).toBe(android.graphics.Rect);
    });

    it("matches a name exactly, embedded NULs included", function () {
        var ns = nsNative.namespace(VIEW);
        expect(ns["View\0suffix"]).toBeUndefined();
        expect("View\0suffix" in ns).toBe(false);
        expect(nsNative.tryResolve(VIEW + "/View\0suffix")).toBeUndefined();
        expect(nsNative.tryResolve(VIEW + "/View.OnClickListener\0suffix")).toBeUndefined();
    });

    it("survives the runtime's generic consumers", function (done) {
        var ns = nsNative.namespace(VIEW);
        var util = require("ns:util");
        expect(outcome(function () { console.log(ns); })).toBe("ok");
        expect(outcome(function () { util.inspect(ns); })).toBe("ok");
        expect(String(ns)).toBe("[object Object]");
        expect(JSON.stringify(ns)).toBe("{}");
        (async function () { return ns; })().then(function (value) {
            expect(value).toBe(ns);
            done();
        }, function (error) {
            fail("awaiting a namespace object should not reject: " + error);
            done();
        });
    });

    it("loads through every require entry point", function () {
        var nsModule = require("ns:module");
        var scopedRequire = nsModule.createRequire(__filename);
        expect(scopedRequire(VIEW)).toBe(nsNative.namespace(VIEW));
        expect(require.resolve(VIEW)).toBe(VIEW);
    });

    it("keeps resolving when used as a prototype", function () {
        var derived = Object.create(nsNative.namespace("ns:native/android/java.util"));
        expect(derived.HashMap).toBe(java.util.HashMap);
    });

    it("reads every name of another platform, and of a shared library the app lacks, as undefined", function () {
        var uikit = nsNative.namespace("ns:native/ios/UIKit");
        expect(nsNative.namespace("ns:native/ios/UIKit")).toBe(uikit);
        expect(uikit.UIView).toBeUndefined();
        expect("UIView" in uikit).toBe(false);
        expect(nsNative.namespace("ns:native/ios/android.view").View).toBeUndefined();
        expect(nsNative.namespace("ns:native/shared/android.view").View).toBeUndefined();
        expect(nsNative.namespace("ns:native/shared/nosuchlibrary").sqlite3_open).toBeUndefined();
    });

    it("leaves names generic code probes undefined", function () {
        var ns = nsNative.namespace(VIEW);
        expect(ns.then).toBeUndefined();
        expect(ns.toJSON).toBeUndefined();
        expect(ns.__esModule).toBeUndefined();
        expect(ns[Symbol.toPrimitive]).toBeUndefined();
    });

    describe("resolve and tryResolve", function () {
        it("return the global object", function () {
            expect(nsNative.resolve(VIEW + "/View")).toBe(android.view.View);
            expect(nsNative.tryResolve("ns:native/android/java.lang/Runnable")).toBe(java.lang.Runnable);
            expect(nsNative.resolve("ns:native/android/org.json/JSONObject")).toBe(org.json.JSONObject);
        });

        it("walk nested types as Outer.Inner", function () {
            expect(nsNative.resolve(VIEW + "/View.OnClickListener")).toBe(android.view.View.OnClickListener);
            expect(nsNative.resolve("ns:native/android/java.util/Map.Entry")).toBe(java.util.Map.Entry);
            expect(nsNative.resolve("ns:native/android/android.view/ViewGroup.LayoutParams"))
                .toBe(android.view.ViewGroup.LayoutParams);
            expect(nsNative.resolve("ns:native/android/android.provider/ContactsContract.CommonDataKinds.Phone"))
                .toBe(android.provider.ContactsContract.CommonDataKinds.Phone);
            expect(nsNative.resolve(COMPANIONS + "/KotlinClassWithCompanion.Companion"))
                .toBe(com.tns.tests.kotlin.companions.KotlinClassWithCompanion.Companion);
            expect(nsNative.resolve(COMPANIONS + "/KotlinClassWithNamedCompanion.NamedCompanion")
                .getStringFromNamedCompanion()).toBe("testCompanion");
            expect(nsNative.resolve(COMPANIONS + "/KotlinInterfaceWithCompanion.Companion"))
                .toBe(com.tns.tests.kotlin.companions.KotlinInterfaceWithCompanion.Companion);
            expect(nsNative.tryResolve(COMPANIONS + "/KotlinClassWithCompanion$Companion")).toBeUndefined();
            expect(nsNative.tryResolve(COMPANIONS + "/KotlinClassWithNamedCompanion.Companion")).toBeUndefined();
        });

        it("disagree only on a miss", function () {
            expect(function () {
                nsNative.resolve(VIEW + "/NoSuchClass");
            }).toThrowError(/'NoSuchClass' from 'ns:native\/android\/android.view' is not in this app's metadata/);
            expect(function () {
                nsNative.resolve("ns:native/android/com.nosuch.pkg/Foo");
            }).toThrowError(/'ns:native\/android\/com.nosuch.pkg' is not a package or a C library in this app's metadata/);
            expect(function () {
                nsNative.resolve("ns:native/ios/UIKit/UIView");
            }).toThrowError(/not available on android/);
            expect(function () {
                nsNative.resolve("ns:native/shared/nosuchlibrary/some_function");
            }).toThrowError(/not available on android: this app has no metadata for the library/);
            ["/NoSuchClass", "/View.NoSuchInner", "/View$OnClickListener", "/View..OnClickListener",
                "/View.", "/view", "/View.VISIBLE"].forEach(function (symbol) {
                expect(nsNative.tryResolve(VIEW + symbol)).toBeUndefined();
                expect(function () { nsNative.resolve(VIEW + symbol); }).toThrowError(Error);
            });
            expect(nsNative.tryResolve("ns:native/android/android/view")).toBeUndefined();
            expect(nsNative.tryResolve("ns:native/android/com.nosuch.pkg/Foo")).toBeUndefined();
            expect(nsNative.tryResolve("ns:native/ios/UIKit/UIView")).toBeUndefined();
        });

        it("reject malformed specifiers", function () {
            [VIEW, "ns:native/android", "ns:native", VIEW + "/View/OnClickListener",
                "ns:native/android//View", "android.view/View"].forEach(function (specifier) {
                expect(function () { nsNative.resolve(specifier); }).toThrowError(TypeError);
                expect(function () { nsNative.tryResolve(specifier); }).toThrowError(TypeError);
            });
            expect(function () { nsNative.resolve(); }).toThrowError(TypeError);
            expect(function () { nsNative.tryResolve(42); }).toThrowError(TypeError);
        });
    });

    describe("namespace()", function () {
        it("rejects malformed specifiers", function () {
            expect(function () { nsNative.namespace("ns:native/android"); })
                .toThrowError(TypeError, /ns:native\/<platform>\/<namespace>/);
            expect(function () { nsNative.namespace("ns:native/android/"); }).toThrowError(TypeError);
            expect(function () { nsNative.namespace("ns:native//android.view"); }).toThrowError(TypeError);
            expect(function () { nsNative.namespace(VIEW + "/View"); })
                .toThrowError(TypeError, /names a single symbol.*resolve\(/);
            expect(function () { nsNative.namespace("android.view"); }).toThrowError(TypeError);
            expect(function () { nsNative.namespace(); }).toThrowError(TypeError);
        });
    });

    describe("as modules", function () {
        it("make the namespace object the default export", function (done) {
            Promise.all([
                import(VIEW),
                import(VIEW),
                import("ns:native"),
            ]).then(function (modules) {
                expect(modules[0].default).toBe(nsNative.namespace(VIEW));
                expect(Object.keys(modules[0])).toEqual(["default"]);
                expect(modules[1]).toBe(modules[0]);
                expect(modules[2].default).toBe(nsNative);
                expect(modules[2].namespace).toBe(nsNative.namespace);
                done();
            }, function (error) {
                fail("import of an ns:native namespace should resolve: " + error);
                done();
            });
        });

        it("resolve through a static import", function (done) {
            import("~/testNsNativeImport.mjs").then(function (module) {
                expect(module.view).toBe(nsNative.namespace(VIEW));
                expect(module.viewNamespace.default).toBe(module.view);
                expect(module.View).toBe(android.view.View);
                expect(module.resolved).toBe(android.view.View.OnClickListener);
                done();
            }, function (error) {
                fail("static import of ns:native should resolve: " + error);
                done();
            });
        });

        it("reject a specifier that is not a namespace", function (done) {
            var specifiers = ["ns:native/android", VIEW + "/View", "ns:native/android/"];
            Promise.all(specifiers.map(function (specifier) {
                return import(specifier).then(function () {
                    return specifier + " resolved";
                }, function (error) {
                    return error instanceof Error ? null : specifier + " rejected with " + error;
                });
            })).then(function (problems) {
                expect(problems.filter(Boolean)).toEqual([]);
                expect(function () { require("ns:native/android"); }).toThrowError(/namespace/);
                expect(function () { require(VIEW + "/View"); }).toThrowError(/names a single symbol/);
                done();
            });
        });
    });

    it("resolves the same way in a worker, whichever path comes first", function (done) {
        var worker = new Worker("./nsNativeIdentityWorker.js");
        worker.onmessage = function (event) {
            expect(event.data).toEqual({
                mismatches: [],
                missIsUndefined: true,
                runnableInstanceOf: true,
                viewInstanceOf: true,
                jsonFrom: "{\"a\":1}",
            });
            worker.terminate();
            done();
        };
        worker.onerror = function (event) {
            worker.terminate();
            fail("worker error: " + event.message);
            done();
        };
    });
});

describe("ns:native namespace wrappers", function () {
    // TypeScript's CommonJS interop helpers and webpack's import() runtime, as they emit them.
    var __createBinding = Object.create ? (function (o, m, k, k2) {
        if (k2 === undefined) k2 = k;
        var desc = Object.getOwnPropertyDescriptor(m, k);
        if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
            desc = { enumerable: true, get: function () { return m[k]; } };
        }
        Object.defineProperty(o, k2, desc);
    }) : (function (o, m, k, k2) {
        if (k2 === undefined) k2 = k;
        o[k2] = m[k];
    });
    var __setModuleDefault = Object.create ? (function (o, v) {
        Object.defineProperty(o, "default", { enumerable: true, value: v });
    }) : function (o, v) {
        o["default"] = v;
    };
    function __importStar(mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
        __setModuleDefault(result, mod);
        return result;
    }
    function __importDefault(mod) {
        return (mod && mod.__esModule) ? mod : { "default": mod };
    }
    var getProto = Object.getPrototypeOf;
    function webpackFakeNamespace(value, mode) {
        if (typeof value === "object" && value) {
            if ((mode & 4) && value.__esModule) return value;
            if ((mode & 16) && typeof value.then === "function") return value;
        }
        var ns = Object.create(null);
        Object.defineProperty(ns, Symbol.toStringTag, { value: "Module" });
        Object.defineProperty(ns, "__esModule", { value: true });
        var def = {};
        var leafPrototypes = [null, getProto({}), getProto([]), getProto(getProto)];
        for (var current = mode & 2 && value; typeof current == "object" && !~leafPrototypes.indexOf(current); current = getProto(current)) {
            Object.getOwnPropertyNames(current).forEach(function (key) { def[key] = function () { return value[key]; }; });
        }
        def["default"] = function () { return value; };
        for (var key in def) {
            if (!Object.prototype.hasOwnProperty.call(ns, key)) {
                Object.defineProperty(ns, key, { enumerable: true, get: def[key] });
            }
        }
        return ns;
    }

    it("gives __importStar and __importDefault nothing but default", function () {
        var os = require("ns:native/android/android.os");
        expect(os.Handler).toBe(android.os.Handler);
        expect(os.__esModule).toBeUndefined();
        var star = __importStar(os);
        expect(Object.keys(star)).toEqual(["default"]);
        expect(star.Handler).toBeUndefined();
        expect(star.default.Handler).toBe(android.os.Handler);
        expect(__importDefault(os).Handler).toBeUndefined();
    });

    it("gives webpack's import() namespace only the members read before it is made", function () {
        var gesture = require("ns:native/android/android.gesture");
        var before = webpackFakeNamespace(gesture, 23);
        expect(Object.keys(before)).toEqual(["default"]);
        expect(before.GestureLibraries).toBeUndefined();
        expect(gesture.GestureLibraries).toBe(android.gesture.GestureLibraries);
        expect(webpackFakeNamespace(gesture, 23).GestureLibraries).toBe(android.gesture.GestureLibraries);
    });
});
