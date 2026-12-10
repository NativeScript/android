describe("Prebuilt classes of anonymous extends", function () {

    // DexFactory writes the classes it generates at runtime to one of these directories
    // (see RuntimeHelper). A class the static binding generator built must be loaded from
    // the APK and leave nothing here.
    var filesDir = __dirname.replace(/\/app\/tests$/, "");
    var dataDir = filesDir.replace(/\/files$/, "");
    var dexDirs = [dataDir + "/code_cache/secondary-dexes", filesDir + "/secondary-dexes"];

    function generatedDexFiles(instance) {
        var proxyName = instance.getClass().getName().replace(/^com\.tns\.gen\./, "");
        var result = [];
        dexDirs.forEach(function (dir) {
            var files = new java.io.File(dir).list();
            if (!files) {
                return;
            }
            for (var i = 0; i < files.length; i++) {
                var file = files[i];
                if (file.indexOf(proxyName + "-") === 0 && /\.dex$/.test(file)) {
                    result.push(file);
                }
            }
        });
        return result;
    }

    it("loads an anonymous extend's class from the APK", function () {
        var Anonymous = java.lang.Object.extend({
            toString: function () {
                return "anonymous";
            }
        });
        var instance = new Anonymous();

        expect(instance.toString()).toBe("anonymous");
        expect(generatedDexFiles(instance)).toEqual([]);
    });

    it("loads a TypeScript-compiled native class from the APK", function () {
        var CompiledClass = (function (_super) {
            __extends(CompiledClass, _super);
            function CompiledClass() {
                var _this = _super.call(this) || this;
                return global.__native(_this);
            }
            CompiledClass.prototype.toString = function () {
                return "compiled";
            };
            return CompiledClass;
        }(java.lang.Object));
        var instance = new CompiledClass();

        expect(instance.toString()).toBe("compiled");
        expect(generatedDexFiles(instance)).toEqual([]);
    });

    it("loads a TypeScript-compiled native class without a constructor from the APK", function () {
        var NoConstructorClass = (function (_super) {
            __extends(NoConstructorClass, _super);
            function NoConstructorClass() {
                return _super !== null && _super.apply(this, arguments) || this;
            }
            NoConstructorClass.prototype.toString = function () {
                return "no constructor";
            };
            return NoConstructorClass;
        }(java.lang.Object));
        var instance = new NoConstructorClass();

        expect(instance.toString()).toBe("no constructor");
        expect(generatedDexFiles(instance)).toEqual([]);
    });

    it("loads the class of an extend in a file with $ in its name from the APK", function () {
        var DollarFileObject = require("./prebuiltExtend$Dollar").DollarFileObject;
        var instance = new DollarFileObject();

        expect(instance.toString()).toBe("dollar file");
        expect(generatedDexFiles(instance)).toEqual([]);
    });

    it("names the classes of extends on the first line of a CommonJS file by the file's columns", function () {
        var minified = require("./prebuiltExtendLineOneMinified");
        var first = new minified.First();
        var second = new minified.Second();

        expect(first.toString()).toBe("first");
        expect(second.toString()).toBe("second");
        expect(String(first.getClass().getName())).toMatch(/_1_30_$/);
        expect(String(second.getClass().getName())).toMatch(/_1_142_$/);
        expect(generatedDexFiles(first)).toEqual([]);
        expect(generatedDexFiles(second)).toEqual([]);
    });

    it("loads the class of an extend on the first line of an ES module from the APK", function () {
        var LineOneObject = require("./prebuiltExtendLineOne.mjs").LineOneObject;
        var instance = new LineOneObject();

        expect(instance.toString()).toBe("line one");
        expect(generatedDexFiles(instance)).toEqual([]);
    });

    describe("reached through ns:native", function () {
        var nsNative = require("ns:native");
        var lang = nsNative.namespace("ns:native/android/java.lang");
        var NsObject = nsNative.resolve("ns:native/android/java.lang/Object");

        it("loads an anonymous extend of a namespace member from the APK", function () {
            var Extended = lang.Object.extend({
                toString: function () {
                    return "ns:native extend";
                }
            });
            var instance = new Extended();

            expect(instance.toString()).toBe("ns:native extend");
            expect(generatedDexFiles(instance)).toEqual([]);
        });

        it("loads a TypeScript-compiled class of a resolve() result from the APK", function () {
            var Resolved = (function (_super) {
                __extends(Resolved, _super);
                function Resolved() {
                    return _super !== null && _super.apply(this, arguments) || this;
                }
                Resolved.prototype.toString = function () {
                    return "ns:native resolved";
                };
                return Resolved;
            }(NsObject));
            var instance = new Resolved();

            expect(instance.toString()).toBe("ns:native resolved");
            expect(generatedDexFiles(instance)).toEqual([]);
        });

        it("loads the implementation of a nested interface from the APK", function () {
            // No other code of the app implements it, so only this call site can prebuild its class.
            var OnLongClickListener = nsNative.resolve("ns:native/android/android.view/View.OnLongClickListener");
            var listener = new OnLongClickListener({
                onLongClick: function () {
                    return true;
                }
            });

            expect(listener instanceof android.view.View.OnLongClickListener).toBe(true);
            expect(listener.onLongClick(null)).toBe(true);
            expect(generatedDexFiles(listener)).toEqual([]);
        });

        it("loads an extend of an ES module's default import from the APK", function () {
            var DefaultImportObject = require("./prebuiltExtendNsNative.mjs").DefaultImportObject;
            var instance = new DefaultImportObject();

            expect(instance.toString()).toBe("ns:native default import");
            expect(generatedDexFiles(instance)).toEqual([]);
        });
    });

    it("caches a class generated at runtime under the name DexFactory looks up", function () {
        // A computed member hides the extend from the static binding generator, and
        // a member no other extend has keeps a content-keyed name from matching a
        // prebuilt class.
        var ext = "ex" + "tend";
        var RuntimeGenerated = java.lang.Object[ext]({
            toString: function () {
                return "runtime generated";
            },
            runtimeGeneratedMarker: true
        });
        var instance = new RuntimeGenerated();

        expect(instance.toString()).toBe("runtime generated");
        var files = generatedDexFiles(instance);
        expect(files.length).toBe(1);
        // <name>-<update time>-<version code>-<content digest>.dex, as DexFactory.getDexFile probes it.
        expect(files[0]).toMatch(/-\d+-\d+-[0-9a-f]{10}\.dex$/);
    });
});
