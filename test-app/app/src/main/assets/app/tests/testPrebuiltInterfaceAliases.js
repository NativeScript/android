describe("Interfaces of prebuilt classes", function () {
    var RunnableAlias = java.lang.Runnable;

    // With -PuseContentBindings a class the generator saw only part of asks for another name,
    // so no prebuilt class answers it and nothing is rejected.
    var contentKeyed = (function () {
        try {
            java.lang.Class.forName("com.tns.gen.ContentKeyedBindings", false, com.tns.Runtime.class.getClassLoader());
            return true;
        } catch (e) {
            return false;
        }
    }());

    function expectRejectedPrebuilt(instance, className, reason) {
        // A content-keyed name may also be the name of another class with the same content.
        if (contentKeyed) {
            return;
        }
        var name = String(instance.getClass().getName());
        expect(runtimeGeneratedEntries(name).length).toBe(1);
        expect(name).toMatch(new RegExp("_" + className + "_runtime$"));
        var prebuiltName = "com.tns.gen." + name.replace(/_runtime$/, "");
        expect(com.tns.tests.LogcatUtil.countJsWarnings(prebuiltName, reason)).toBe(1);
    }

    function runtimeGeneratedEntries(loadedName) {
        var lines = com.tns.DexFactory.getRuntimeGeneratedClasses();
        var result = [];
        for (var i = 0; i < lines.length; i++) {
            var fields = String(lines[i]).split(" ");
            if (fields[2] === loadedName) {
                result.push({ source: fields[0], loaded: fields[2], requested: fields[3] });
            }
        }
        return result;
    }

    function runFromJava(instance) {
        java.util.concurrent.Executors.callable(instance).call();
    }

    it("loads a class whose interface is listed through a local alias from the APK", function () {
        var runs = 0;
        var Aliased = (function (_super) {
            __extends(Aliased, _super);
            function Aliased() {
                var _this = _super.call(this) || this;
                return global.__native(_this);
            }
            Aliased.prototype.run = function () {
                runs++;
            };
            Aliased = __decorate([
                Interfaces([RunnableAlias])
            ], Aliased);
            return Aliased;
        }(java.lang.Object));
        var instance = new Aliased();

        expect(java.lang.Runnable.class.isAssignableFrom(instance.getClass())).toBe(true);
        runFromJava(instance);
        expect(runs).toBe(1);
        expect(runtimeGeneratedEntries(instance.getClass().getName())).toEqual([]);
    });

    it("generates a class whose interface the static binding generator cannot name at runtime", function () {
        function runnableType() {
            return java.lang.Runnable;
        }
        var runs = 0;
        var Unnamed = (function (_super) {
            __extends(Unnamed, _super);
            function Unnamed() {
                var _this = _super.call(this) || this;
                return global.__native(_this);
            }
            Unnamed.prototype.run = function () {
                runs++;
            };
            Unnamed = __decorate([
                Interfaces([runnableType()])
            ], Unnamed);
            return Unnamed;
        }(java.lang.Object));
        var instance = new Unnamed();

        expect(java.lang.Runnable.class.isAssignableFrom(instance.getClass())).toBe(true);
        runFromJava(instance);
        expect(runs).toBe(1);
        expect(runtimeGeneratedEntries(instance.getClass().getName()).length).toBe(1);
    });

    it("generates a class in place of a prebuilt one built without a method added after the class body, and warns", function () {
        var LateMember = (function (_super) {
            __extends(LateMember, _super);
            function LateMember() {
                var _this = _super.call(this) || this;
                return global.__native(_this);
            }
            LateMember.prototype.run = function () {
            };
            return LateMember;
        }(java.lang.Object));
        LateMember.prototype.toString = function () {
            return "late member";
        };
        var instance = new LateMember();

        expect(String(java.lang.String.valueOf(instance))).toBe("late member");
        expectRejectedPrebuilt(instance, "LateMember", "was built without toString");
    });

    it("generates a class in place of a prebuilt one that lacks a listed interface, and warns", function () {
        var runs = 0;
        var LateInterface = (function (_super) {
            __extends(LateInterface, _super);
            function LateInterface() {
                var _this = _super.call(this) || this;
                return global.__native(_this);
            }
            LateInterface.prototype.run = function () {
                runs++;
            };
            return LateInterface;
        }(java.lang.Object));
        // The generator builds the class from the class body, without the interface.
        LateInterface.prototype.interfaces = [java.lang.Runnable];
        var instance = new LateInterface();

        expect(java.lang.Runnable.class.isAssignableFrom(instance.getClass())).toBe(true);
        runFromJava(instance);
        expect(runs).toBe(1);

        // Java creates an instance by the generated class alone.
        runFromJava(com.tns.tests.JavaCreated.newInstance(instance.getClass()));
        expect(runs).toBe(2);

        expectRejectedPrebuilt(instance, "LateInterface", "does not implement java.lang.Runnable");
    });

    it("generates a class in place of a prebuilt one that overrides a method deleted before the class is used, and warns", function () {
        var RemovedMember = (function (_super) {
            __extends(RemovedMember, _super);
            function RemovedMember() {
                var _this = _super.call(this) || this;
                return global.__native(_this);
            }
            RemovedMember.prototype.run = function () {
            };
            RemovedMember.prototype.toString = function () {
                return "removed member";
            };
            return RemovedMember;
        }(java.lang.Object));
        delete RemovedMember.prototype.toString;
        var instance = new RemovedMember();

        var declared = instance.getClass().getDeclaredMethods();
        for (var i = 0; i < declared.length; i++) {
            expect(String(declared[i].getName())).not.toBe("toString");
        }
        expectRejectedPrebuilt(instance, "RemovedMember", "overrides toString, which its JavaScript class does not define");
    });

    it("loads from the APK a class whose member overriding a Java method has a value other than a function", function () {
        var ValueMember = java.lang.Object.extend({
            toString: "not a function",
            valueMemberMarker: function () {
            }
        });
        var instance = new ValueMember();

        expect(runtimeGeneratedEntries(instance.getClass().getName())).toEqual([]);
        expect(instance.getClass().getDeclaredMethod("toString", []) !== null).toBe(true);
    });

    it("generates a class in place of a prebuilt one that implements an interface dropped before the class is used, and warns", function () {
        var ExtraInterface = (function (_super) {
            __extends(ExtraInterface, _super);
            function ExtraInterface() {
                var _this = _super.call(this) || this;
                return global.__native(_this);
            }
            ExtraInterface.prototype.run = function () {
            };
            ExtraInterface = __decorate([
                Interfaces([java.lang.Runnable])
            ], ExtraInterface);
            return ExtraInterface;
        }(java.lang.Object));
        ExtraInterface.prototype.interfaces = [];
        var instance = new ExtraInterface();

        expect(java.lang.Runnable.class.isAssignableFrom(instance.getClass())).toBe(false);
        expectRejectedPrebuilt(instance, "ExtraInterface", "implements java.lang.Runnable, which its JavaScript class does not list");
    });
});
